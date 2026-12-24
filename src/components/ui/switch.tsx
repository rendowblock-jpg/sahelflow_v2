"use client"

import * as React from "react"
import { Switch as SwitchPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch inline-flex shrink-0 items-center rounded-full border border-transparent bg-clip-padding transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 min-h-6 data-[size=default]:h-6 data-[size=default]:w-9 data-[size=default]:border-y-[2px] data-[size=sm]:h-6 data-[size=sm]:w-7 data-[size=sm]:border-y-[4px] max-sm:data-[size=default]:h-10 max-sm:data-[size=default]:w-12 max-sm:data-[size=default]:border-y-[10px] max-sm:data-[size=sm]:h-10 max-sm:data-[size=sm]:w-11 max-sm:data-[size=sm]:border-y-[12px] max-sm:border-x-[6px] max-sm:border-transparent max-sm:bg-clip-padding max-sm:shadow-none data-[state=checked]:bg-primary data-[state=unchecked]:bg-input dark:data-[state=unchecked]:bg-input/80",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block rounded-full bg-card shadow-xs ring-0 transition-transform group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 group-data-[size=default]/switch:data-[state=checked]:translate-x-[17px] group-data-[size=default]/switch:rtl:data-[state=checked]:-translate-x-[17px] group-data-[size=sm]/switch:data-[state=checked]:translate-x-[13px] group-data-[size=sm]/switch:rtl:data-[state=checked]:-translate-x-[13px] data-[state=unchecked]:translate-x-px rtl:data-[state=unchecked]:-translate-x-px dark:data-[state=checked]:bg-primary-foreground dark:data-[state=unchecked]:bg-foreground"
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
