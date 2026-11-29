//go:build windows

package main

import (
	"os"
	"syscall"
	"unsafe"
)

// enableWindowsANSI enables ANSI escape code processing on Windows cmd.exe.
// Without this, \033[...m sequences render as garbage text.
func enableWindowsANSI() {
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	setConsoleMode := kernel32.NewProc("SetConsoleMode")
	getConsoleMode := kernel32.NewProc("GetConsoleMode")
	handle := syscall.Handle(os.Stdout.Fd())

	var mode uint32
	r, _, _ := getConsoleMode.Call(uintptr(handle), uintptr(unsafe.Pointer(&mode)))
	if r == 0 {
		return // not a console
	}
	// ENABLE_VIRTUAL_TERMINAL_PROCESSING = 0x0004
	setConsoleMode.Call(uintptr(handle), uintptr(mode|0x0004))
}
