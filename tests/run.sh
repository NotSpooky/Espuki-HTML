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

# Builds a program of the tests and gives it to a script with the rest of the arguments.
with_program() {
  "$espuki" build "tests/tools/$2.espuki" "$results/$1" && node "tests/$1.mjs" "$results/$1"
}

start files check_files
start embed node tests/tools/embed.mjs --check
start refused node tests/refused.mjs "$espuki"
start docs node tests/docs.mjs "$espuki"
start proofs "$espuki" prove tests/proofs/safety.espuki
start writing "$espuki" run tests/writing.espuki
start values "$espuki" run tests/values.espuki
start client with_program client lines
start versions with_program versions versions
start server with_program server site
start long with_program long site
start internet with_program internet internet
if [ -n "$CHROMIUM" ]; then
  start chromium with_program chromium menus
else
  start chromium echo 'skipped the check in a real browser, because the variable CHROMIUM does not have the path of one'
fi
wait

failed=0
for name in files embed docs refused proofs writing values client versions server long internet chromium; do
  cat "$results/$name.output"
  if [ "$(cat "$results/$name.status")" != 0 ]; then
    echo "The check $name failed."
    failed=1
  fi
done
[ $failed = 0 ] && echo 'Every check passed.'
exit $failed
