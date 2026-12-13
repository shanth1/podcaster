#!/bin/sh
set -eu

# Fail only the first FFmpeg invocation from this isolated renderer.
mkdir -p tmp
dir=$(mktemp -d "$PWD/tmp/encoder.XXXXXX")
cat > "$dir/ffmpeg" <<'ENCODER'
#!/bin/sh
if mkdir "$(dirname "$0")/failed" 2>/dev/null; then
  exit 70
fi
PATH="${PATH#*:}"
export PATH
exec ffmpeg "$@"
ENCODER
chmod +x "$dir/ffmpeg"
export PATH="$dir:$PATH"
exec sh infrastructure/mvp/local.sh
