package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

func chromeHome() string {
	return filepath.Join(os.Getenv("LOCALAPPDATA"), "Google", "Chrome", "User Data")
}
func chromeExecutable() string {
	for _, base := range []string{"ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"} {
		if !filepath.IsAbs(os.Getenv(base)) {
			continue
		}
		exe := filepath.Join(os.Getenv(base), "Google", "Chrome", "Application", "chrome.exe")
		if _, e := os.Stat(exe); e != nil {
			continue
		}
		return exe
	}
	return ""
}
func startChrome(args []string) error {
	if exe := chromeExecutable(); exe != "" {
		path, _ := syscall.UTF16PtrFromString(exe)
		for i, arg := range args {
			args[i] = syscall.EscapeArg(arg)
		}
		params, _ := syscall.UTF16PtrFromString(strings.Join(args, " "))
		// SW_SHOWMINNOACTIVE asks Windows to preserve the foreground window.
		result, _, _ := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteW").Call(0, 0, uintptr(unsafe.Pointer(path)), uintptr(unsafe.Pointer(params)), 0, 7)
		if result > 32 {
			return nil
		}
	}
	return errors.New("could not launch Google Chrome")
}

func openSetup(url string) error {
	target, _ := syscall.UTF16PtrFromString(url)
	result, _, _ := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteW").Call(0, 0, uintptr(unsafe.Pointer(target)), 0, 0, 1)
	if result <= 32 {
		return errors.New("could not open your default browser. Run Install.cmd --quiet for command-line setup")
	}
	return nil
}

func locations() (paths, error) {
	base, e := filepath.Abs(os.Getenv("LOCALAPPDATA"))
	if e != nil {
		return paths{}, e
	}
	root := filepath.Join(base, "Programs", "PhoneBoxMusicDeck")
	return paths{root, filepath.Join(root, "native-host.json")}, nil
}

type registry struct{ path string }

const regKey = "Software\\Google\\Chrome\\NativeMessagingHosts\\" + hostName

func (registry) current() (string, error) {
	var h syscall.Handle
	p, _ := syscall.UTF16PtrFromString(regKey)
	e := syscall.RegOpenKeyEx(syscall.HKEY_CURRENT_USER, p, 0, syscall.KEY_READ, &h)
	if e == syscall.ERROR_FILE_NOT_FOUND {
		return "", nil
	}
	if e != nil {
		return "", e
	}
	defer syscall.RegCloseKey(h)
	var buf [32768]uint16
	size := uint32(len(buf) * 2)
	e = syscall.RegQueryValueEx(h, nil, nil, nil, (*byte)(unsafe.Pointer(&buf[0])), &size)
	return syscall.UTF16ToString(buf[:]), e
}
func (registry) set(value string) error {
	reg := filepath.Join(os.Getenv("SystemRoot"), "System32", "reg.exe")
	cmd := exec.Command(reg, "add", "HKCU\\"+regKey, "/ve", "/t", "REG_SZ", "/d", value, "/f")
	if value == "" {
		cmd = exec.Command(reg, "delete", "HKCU\\"+regKey, "/f")
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	return cmd.Run()
}
func notify(s string) {
	text, _ := syscall.UTF16PtrFromString(s)
	title, _ := syscall.UTF16PtrFromString("PhoneBox Music Deck")
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(title)), 0x40)
}
func reveal(folder string) {
	exec.Command(filepath.Join(os.Getenv("SystemRoot"), "explorer.exe"), folder).Start()
}


// A nonblocking exclusive byte-range lock is released by Windows at close or
// process termination; no stale PID file or timestamp heuristic is needed.
func lockNativeOwner(file *os.File) error {
	var overlapped syscall.Overlapped
	result, _, err := syscall.NewLazyDLL("kernel32.dll").NewProc("LockFileEx").Call(
		file.Fd(), 3, 0, 1, 0, uintptr(unsafe.Pointer(&overlapped)))
	if result != 0 {
		return nil
	}
	if errors.Is(err, syscall.Errno(33)) || errors.Is(err, syscall.Errno(997)) {
		return errProfileConflict
	}
	return err
}
