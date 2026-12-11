package main

import (
	"embed"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"

	webview "github.com/jchv/go-webview2"
)

//go:embed web
var assets embed.FS

func main() {
	const address = "127.0.0.1:47653"
	listener, err := net.Listen("tcp4", address)
	if err != nil {
		showError("Close any other Quiet Room window and try again.")
		return
	}
	defer listener.Close()

	files, err := fs.Sub(assets, "web")
	if err != nil {
		showError("The bundled Quiet Room files are unavailable.")
		return
	}
	handler := http.FileServer(http.FS(files))
	server := &http.Server{
		ReadHeaderTimeout: 5 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Host != address || r.Header.Get("Sec-Fetch-Site") == "cross-site" {
				http.Error(w, "Forbidden", http.StatusForbidden)
				return
			}
			handler.ServeHTTP(w, r)
		}),
	}
	defer server.Close()
	go server.Serve(listener)

	cache, err := os.UserCacheDir()
	if err != nil {
		showError("Quiet Room could not find a folder for your settings.")
		return
	}
	view := webview.NewWithOptions(webview.WebViewOptions{
		DataPath: filepath.Join(cache, "Quiet Room", "WebView"),
	})
	if view == nil {
		showError("Quiet Room needs the Microsoft Edge WebView2 Runtime.")
		return
	}
	defer view.Destroy()
	view.SetTitle("Quiet Room")
	view.SetSize(1000, 800, webview.HintNone)
	view.SetSize(360, 550, webview.HintMin)
	view.Navigate("http://" + address + "/?native=1")
	view.Run()
}

func showError(text string) {
	caption, _ := syscall.UTF16PtrFromString("Quiet Room")
	message, _ := syscall.UTF16PtrFromString(text)
	messageBox := syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW")
	messageBox.Call(0, uintptr(unsafe.Pointer(message)), uintptr(unsafe.Pointer(caption)), 0x10)
}
