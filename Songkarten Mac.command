#!/bin/bash
# Doppelklick startet Songkarten auf dem Mac.
cd "$(dirname "$0")/generator" || exit 1
for p in python3.14 python3.13 python3.12 python3.11 /Library/Frameworks/Python.framework/Versions/Current/bin/python3 \
         /opt/homebrew/bin/python3 /usr/local/bin/python3 "$HOME/anaconda3/bin/python3" "$HOME/miniconda3/bin/python3" \
         /opt/anaconda3/bin/python3 /opt/miniconda3/bin/python3 python3; do
  if "$p" -c 'import sys; sys.exit(sys.version_info < (3, 11))' >/dev/null 2>&1; then
    "$p" start.py "$@"
    status=$?
    [ $status -ne 0 ] && read -r -p "Zum Schließen Enter drücken."
    exit $status
  fi
done
echo "Songkarten braucht Python 3.11 oder neuer."
echo "Lade es hier und starte danach noch einmal: https://www.python.org/downloads/"
read -r -p "Zum Schließen Enter drücken."
