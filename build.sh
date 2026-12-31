#!/usr/bin/env bash
# release/index.html 을 만든다. 하는 일은 solitaire/build.sh 에 있다.
exec bash "$(dirname "${BASH_SOURCE[0]}")/solitaire/build.sh" "$@"
