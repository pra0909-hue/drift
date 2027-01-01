#!/usr/bin/env python3
"""Bundles modular web/ assets + web/drift_core.wasm into a standalone HTML preview."""
import base64
import pathlib
import re
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
OUT = pathlib.Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/"
    "6b70af29-0815-44c3-811c-22ce1b8232dc/drift_v02_preview.html"
)

MODULE_ORDER = [
    "protocol.js",
    "math.js",
    "naming.js",
    "voice.js",
    "dialogue.js",
    "shaders.js",
    "renderer.js",
    "main.js",
]

IMPORT_RE = re.compile(r"^\s*import\s+[\s\S]*?from\s+['\"]\.\/[^'\"]+['\"]\s*;\s*$", re.MULTILINE)
EXPORT_DECL_RE = re.compile(r"^export\s+(?=(?:async\s+)?function|class|const|let|var)\b", re.MULTILINE)


def strip_module_syntax(src: str) -> str:
    src = IMPORT_RE.sub("", src)
    src = EXPORT_DECL_RE.sub("", src)
    return src.strip()


def main() -> None:
    check_only = "--check" in sys.argv[1:]
    html = (WEB / "index.html").read_text(encoding="utf-8")
    css = (WEB / "css" / "drift.css").read_text(encoding="utf-8")
    wasm_path = WEB / "drift_core.wasm"
    if not wasm_path.exists():
        raise FileNotFoundError(f"Missing {wasm_path}; build wasm first.")
    wasm_b64 = base64.b64encode(wasm_path.read_bytes()).decode("ascii")

    chunks = [f'window.__DRIFT_WASM_BASE64__ = "{wasm_b64}";']
    for name in MODULE_ORDER:
        mod_src = (WEB / "js" / name).read_text(encoding="utf-8")
        chunks.append(f"// === {name} ===\n{strip_module_syntax(mod_src)}")

    bundled_js = "(function(){\n" + "\n\n".join(chunks) + "\n})();\n"

    with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=False) as tf:
        tf.write(bundled_js)
        tmp_path = pathlib.Path(tf.name)
    try:
        res = subprocess.run(["node", "--check", str(tmp_path)], capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"Bundled JS syntax check failed:\n{res.stderr}")
    finally:
        tmp_path.unlink(missing_ok=True)

    html = re.sub(
        r'<link\s+rel="stylesheet"\s+href="css/drift\.css(?:\?[^"]*)?"\s*\/>',
        lambda _: f"<style>\n{css}\n</style>",
        html,
    )
    html = re.sub(
        r'<script\s+type="module"\s+src="js/main\.js(?:\?[^"]*)?"><\/script>',
        lambda _: f"<script>\n{bundled_js}</script>",
        html,
    )

    if check_only:
        with tempfile.NamedTemporaryFile("w", suffix=".html", encoding="utf-8", delete=False) as out_tf:
            out_tf.write(html)
            out_tmp = pathlib.Path(out_tf.name)
        try:
            print(f"Bundle check OK ({out_tmp.stat().st_size:,} bytes) — JS syntax OK")
        finally:
            out_tmp.unlink(missing_ok=True)
        return

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    print(f"Bundled {OUT} ({OUT.stat().st_size:,} bytes) — JS syntax OK")


if __name__ == "__main__":
    main()
