#!/bin/sh
# Runs every check of the library at the same time and fails when one fails: tests/run.sh [path of espuki]
espuki=${1:-espuki}
cd "$(dirname "$0")/.." || exit 1
results=$(mktemp -d) || exit 1
trap 'rm -rf "$results"' EXIT

# Runs a command in the background, with its output in a file with a name.
start() {
  name=$1
  shift
  ( "$@" > "$results/$name.output" 2>&1; echo $? > "$results/$name.status" ) &
}

check_files() {
  status=0
  for file in *.espuki examples/*.espuki tests/*.espuki tests/tools/*.espuki; do
    "$espuki" check "$file" || status=1
  done
  return $status
}

# Builds programs of the tests and gives them to a script, which is the first argument.
with_program() {
  script=$1
  shift
  for program in "$@"; do
    "$espuki" build "tests/tools/$program.espuki" "$results/$script-$program" || return 1
    set -- "$@" "$results/$script-$program"
    shift
  done
  node "tests/$script.mjs" "$@"
}

start files check_files
start embed node tests/tools/embed.mjs --check
start refused node tests/refused.mjs "$espuki"
start docs node tests/docs.mjs "$espuki"
start proofs "$espuki" prove tests/proofs/safety.espuki
start writing "$espuki" run tests/writing.espuki
start client with_program client lines
start versions with_program versions versions
start times with_program times times
start accounts with_program accounts accounts
start waits with_program waits waits
start widgets with_program widgets many
start server with_program server site
start first with_program first first
start long with_program long site
start failures with_program failures failing accounts
start internet with_program internet internet
start policy with_program policy pictures
# The programs for a page need a linker, which can be the one of Rust.
linker=$(ls -d "$HOME"/.rustup/toolchains/*/lib/rustlib/*/bin/gcc-ld 2>/dev/null | head -n 1)
steps() {
  PATH="$PATH:$linker" "$espuki" build --target wasm32-unknown-unknown tests/tools/steps.espuki "$results/steps.wasm" || return 1
  node tests/steps.mjs "$results/steps.wasm"
}
start steps steps
# The garden and the clock are programs for a page.
in_browser() {
  for program in examples/garden tests/tools/clock tests/tools/echo tests/tools/badge; do
    PATH="$PATH:$linker" "$espuki" build --target wasm32-unknown-unknown "$program.espuki" "$results/$(basename "$program").wasm" || return 1
  done
  with_program chromium menus first versions accounts waits plots && with_program pictures pictures && with_program silence silence && with_program badges badges
}

if [ -n "$CHROMIUM" ]; then
  start chromium in_browser
else
  start chromium echo 'skipped the check in a real browser, because the variable CHROMIUM does not have the path of one'
fi
wait

failed=0
for name in files embed docs refused proofs writing client versions times accounts waits widgets steps server first long failures internet policy chromium; do
  cat "$results/$name.output"
  if [ "$(cat "$results/$name.status")" != 0 ]; then
    echo "The check $name failed."
    failed=1
  fi
done
[ $failed = 0 ] && echo 'Every check passed.'
exit $failed
