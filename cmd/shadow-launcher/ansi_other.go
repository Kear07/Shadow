//go:build !windows

package main

// enableWindowsANSI is a no-op outside Windows: every other terminal already
// understands ANSI escape codes.
func enableWindowsANSI() {}
