#!/bin/sh
# Minimal example for dependency-free Node.js 24 projects.
set -eu
case "$1" in
  tests)
    if ! find . -type f \( -name '*.test.js' -o -name '*.test.mjs' -o -name '*.test.ts' \) -print -quit | grep -q .; then
      echo "No supported *.test.js, *.test.mjs or *.test.ts files found." >&2
      exit 1
    fi
    exec node --test './**/*.test.{js,mjs,ts}'
    ;;
  types)
    echo "This example image only supports Node tests. Configure a trusted image with your type checker." >&2
    exit 1
    ;;
  *) exit 1 ;;
esac
