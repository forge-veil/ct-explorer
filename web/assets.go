// Package web embeds the public files served by CT Explorer.
package web

import "embed"

// Files includes only browser assets, never Go source.
//
//go:embed *.html ct*.js ct.css ct-mark.svg
var Files embed.FS
