use sha2::{Digest, Sha256};

const DEVICE_BINDING_DOMAIN: &[u8] = b"sahelflow.device-binding.v1";
const RAW_SMBIOS_HEADER_LEN: usize = 8;
const SYSTEM_INFORMATION_TYPE: u8 = 1;
const END_OF_TABLE_TYPE: u8 = 127;

fn next_structure(table: &[u8], formatted_end: usize) -> Result<usize, String> {
    let mut cursor = formatted_end;
    while cursor + 1 < table.len() {
        if table[cursor] == 0 && table[cursor + 1] == 0 {
            return Ok(cursor + 2);
        }
        cursor += 1;
    }
    Err("SMBIOS structure has no string terminator".to_owned())
}

fn extract_system_uuid(raw: &[u8]) -> Result<[u8; 16], String> {
    if raw.len() < RAW_SMBIOS_HEADER_LEN {
        return Err("raw SMBIOS data is truncated".to_owned());
    }
    let declared_length = u32::from_le_bytes(
        raw[4..8]
            .try_into()
            .map_err(|_| "raw SMBIOS length is invalid")?,
    ) as usize;
    if declared_length == 0 || declared_length > raw.len() - RAW_SMBIOS_HEADER_LEN {
        return Err("raw SMBIOS table length is invalid".to_owned());
    }

    let table = &raw[RAW_SMBIOS_HEADER_LEN..RAW_SMBIOS_HEADER_LEN + declared_length];
    let mut offset = 0;
    while offset + 4 <= table.len() {
        let structure_type = table[offset];
        let formatted_length = table[offset + 1] as usize;
        if formatted_length < 4 || offset + formatted_length > table.len() {
            return Err("SMBIOS structure length is invalid".to_owned());
        }
        if structure_type == SYSTEM_INFORMATION_TYPE {
            if formatted_length < 24 {
                return Err("SMBIOS system-information UUID is unavailable".to_owned());
            }
            let mut uuid = [0_u8; 16];
            uuid.copy_from_slice(&table[offset + 8..offset + 24]);
            if is_unusable_oem_uuid(&uuid) {
                return Err("SMBIOS system-information UUID is not usable".to_owned());
            }
            return Ok(uuid);
        }
        if structure_type == END_OF_TABLE_TYPE {
            break;
        }
        offset = next_structure(table, offset + formatted_length)?;
    }
    Err("SMBIOS system-information structure is missing".to_owned())
}

fn binding_from_raw_smbios(raw: &[u8]) -> Result<String, String> {
    let uuid = extract_system_uuid(raw)?;
    let mut hasher = Sha256::new();
    hasher.update(DEVICE_BINDING_DOMAIN);
    hasher.update([0]);
    hasher.update(uuid);
    let digest = hasher.finalize();
    let mut encoded = String::with_capacity(70);
    encoded.push_str("sfdb1_");
    for byte in digest {
        use std::fmt::Write as _;
        write!(&mut encoded, "{byte:02x}")
            .map_err(|_| "device binding encoding failed".to_owned())?;
    }
    Ok(encoded)
}

#[cfg(target_os = "windows")]
fn raw_smbios() -> Result<Vec<u8>, String> {
    use windows_sys::Win32::System::SystemInformation::GetSystemFirmwareTable;

    const RSMB_PROVIDER: u32 = u32::from_be_bytes(*b"RSMB");
    let required = unsafe { GetSystemFirmwareTable(RSMB_PROVIDER, 0, std::ptr::null_mut(), 0) };
    if required == 0 {
        return Err(format!(
            "GetSystemFirmwareTable size query failed: {}",
            std::io::Error::last_os_error()
        ));
    }
    let mut raw = vec![0_u8; required as usize];
    let written =
        unsafe { GetSystemFirmwareTable(RSMB_PROVIDER, 0, raw.as_mut_ptr().cast(), required) };
    if written != required {
        raw.fill(0);
        return Err("GetSystemFirmwareTable returned an incomplete table".to_owned());
    }
    Ok(raw)
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum DeviceBindingProvenance {
    Smbios,
    MachineGuid,
}

const OEM_PLACEHOLDER_UUIDS: [[u8; 16]; 3] = [
    // 03000200-0400-0500-0006-000700080009 (AMI/ASUS/Gigabyte raw byte layout)
    [
        0x03, 0x00, 0x02, 0x00, 0x04, 0x00, 0x05, 0x00, 0x00, 0x06, 0x00, 0x07, 0x00, 0x08, 0x00,
        0x09,
    ],
    // 00020003-0004-0005-0006-000700080009 (SMBIOS RFC 4122 / alternate endianness)
    [
        0x00, 0x02, 0x00, 0x03, 0x00, 0x04, 0x00, 0x05, 0x00, 0x06, 0x00, 0x07, 0x00, 0x08, 0x00,
        0x09,
    ],
    // 00010203-0405-0607-0809-0a0b0c0d0e0f (generic white-box placeholder)
    [
        0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e,
        0x0f,
    ],
];

fn is_unusable_oem_uuid(uuid: &[u8; 16]) -> bool {
    // Reject all-0x00, all-0xFF, and any single-byte repeating pattern (e.g. 0xAA * 16).
    if uuid.iter().all(|byte| *byte == uuid[0]) {
        return true;
    }
    OEM_PLACEHOLDER_UUIDS.iter().any(|denied| denied == uuid)
}

fn resolve_binding_with_fallback<FSmbios, FGuid>(
    read_smbios: FSmbios,
    read_machine_guid: FGuid,
) -> Result<(String, DeviceBindingProvenance), String>
where
    FSmbios: FnOnce() -> Result<Vec<u8>, String>,
    FGuid: FnOnce() -> Result<String, String>,
{
    match read_smbios() {
        Ok(mut raw) => {
            let parsed = binding_from_raw_smbios(&raw);
            raw.fill(0);
            match parsed {
                Ok(binding) => Ok((binding, DeviceBindingProvenance::Smbios)),
                Err(_smbios_err) => {
                    let fallback = read_machine_guid()?;
                    Ok((fallback, DeviceBindingProvenance::MachineGuid))
                }
            }
        }
        Err(_smbios_err) => {
            let fallback = read_machine_guid()?;
            Ok((fallback, DeviceBindingProvenance::MachineGuid))
        }
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn current_device_binding() -> Result<String, String> {
    let (binding, provenance) = resolve_binding_with_fallback(raw_smbios, machine_guid_binding)?;
    if provenance == DeviceBindingProvenance::MachineGuid {
        eprintln!("[sahelflow] device binding resolved via machine_guid fallback");
    }
    Ok(binding)
}

/// White-box machines ship an all-zero SMBIOS UUID. The Windows MachineGuid
/// is the fallback identity. It uses a different domain byte so it can never
/// collide with a real SMBIOS binding.
pub(crate) fn binding_from_machine_guid(guid: &str) -> Result<String, String> {
    let trimmed = guid.trim();
    if trimmed.len() < 8 || trimmed.chars().all(|char| char == '0' || char == '-') {
        return Err("Windows MachineGuid is not usable".to_owned());
    }
    let mut hasher = Sha256::new();
    hasher.update(DEVICE_BINDING_DOMAIN);
    hasher.update([1]);
    hasher.update(trimmed.as_bytes());
    let digest = hasher.finalize();
    let mut encoded = String::with_capacity(70);
    encoded.push_str("sfdb1_");
    for byte in digest {
        use std::fmt::Write as _;
        write!(&mut encoded, "{byte:02x}")
            .map_err(|_| "device binding encoding failed".to_owned())?;
    }
    Ok(encoded)
}

#[cfg(target_os = "windows")]
fn machine_guid_binding() -> Result<String, String> {
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
    let subkey: Vec<u16> = std::ffi::OsStr::new("SOFTWARE\\Microsoft\\Cryptography")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let name: Vec<u16> = std::ffi::OsStr::new("MachineGuid")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut bytes = vec![0_u16; 80];
    let mut size = (bytes.len() * 2) as u32;
    let read = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            subkey.as_ptr(),
            name.as_ptr(),
            RRF_RT_REG_SZ,
            null_mut(),
            bytes.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if read != ERROR_SUCCESS {
        return Err(format!(
            "Windows MachineGuid is unavailable ({})",
            std::io::Error::from_raw_os_error(read as i32)
        ));
    }
    let chars = (size as usize / 2).saturating_sub(1);
    let guid = String::from_utf16_lossy(&bytes[..chars.min(bytes.len())]);
    binding_from_machine_guid(&guid)
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn current_device_binding() -> Result<String, String> {
    Err("SahelFlow device binding is supported only on Windows".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_unusable_uuid_is_not_a_machine_guid_binding() {
        let zeros = binding_from_raw_smbios(&raw_table([0; 16]));
        assert!(zeros.expect_err("zero uuid").contains("not usable"));
        let guid = binding_from_machine_guid("4c4c4544-0032-4410-8051-b7c04f583532")
            .expect("machine guid");
        assert!(guid.starts_with("sfdb1_"));
        assert_ne!(
            guid,
            binding_from_machine_guid("4c4c4544-0032-4410-8051-b7c04f583533").expect("other")
        );
        assert!(binding_from_machine_guid("00000000-0000-0000-0000-000000000000").is_err());
    }

    #[test]
    fn rejects_whitebox_oem_placeholder_and_repeating_uuids() {
        for placeholder in OEM_PLACEHOLDER_UUIDS {
            let err = binding_from_raw_smbios(&raw_table(placeholder))
                .expect_err("placeholder OEM UUID must be rejected");
            assert!(err.contains("not usable"));
        }
        for byte in [0x00_u8, 0x11, 0xaa, 0xff] {
            let err = binding_from_raw_smbios(&raw_table([byte; 16]))
                .expect_err("repeating byte UUID must be rejected");
            assert!(err.contains("not usable"));
        }
    }

    #[test]
    fn falls_back_to_machine_guid_on_any_smbios_error() {
        let (binding, provenance) = resolve_binding_with_fallback(
            || Err("GetSystemFirmwareTable size query failed: access denied".to_owned()),
            || binding_from_machine_guid("4c4c4544-0032-4410-8051-b7c04f583532"),
        )
        .expect("should fall back on SMBIOS syscall error");
        assert_eq!(provenance, DeviceBindingProvenance::MachineGuid);
        assert!(binding.starts_with("sfdb1_"));

        let (binding2, provenance2) = resolve_binding_with_fallback(
            || Ok(raw_table(OEM_PLACEHOLDER_UUIDS[0])),
            || binding_from_machine_guid("4c4c4544-0032-4410-8051-b7c04f583532"),
        )
        .expect("should fall back on placeholder OEM UUID");
        assert_eq!(provenance2, DeviceBindingProvenance::MachineGuid);
        assert_eq!(binding, binding2);
    }

    fn raw_table(uuid: [u8; 16]) -> Vec<u8> {
        let mut table = vec![1, 25, 1, 0, 1, 2, 3, 4];
        table.extend_from_slice(&uuid);
        table.push(0);
        table.extend_from_slice(b"vendor\0product\0version\0serial\0\0");
        table.extend_from_slice(&[127, 4, 0xff, 0xff, 0, 0]);
        let mut raw = vec![0, 3, 6, 0];
        raw.extend_from_slice(&(table.len() as u32).to_le_bytes());
        raw.extend_from_slice(&table);
        raw
    }

    #[test]
    fn hashes_only_the_direct_smbios_system_uuid() {
        let raw = raw_table([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
        let binding = binding_from_raw_smbios(&raw).expect("device binding");
        assert_eq!(binding.len(), 70);
        assert!(binding.starts_with("sfdb1_"));
        assert_eq!(
            binding,
            binding_from_raw_smbios(&raw).expect("stable binding")
        );
        assert!(!binding.contains("01020304"));
    }

    #[test]
    fn rejects_missing_or_placeholder_system_uuid() {
        assert!(binding_from_raw_smbios(&raw_table([0; 16])).is_err());
        assert!(binding_from_raw_smbios(&raw_table([0xff; 16])).is_err());
        assert!(binding_from_raw_smbios(&[0; 7]).is_err());
    }
}
