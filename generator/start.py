"""Startet das Fenster. Richtet beim ersten Mal alles Nötige ein. Braucht nur Python selbst."""
import importlib.util
import os
import subprocess
import sys

ORDNER = os.path.dirname(os.path.abspath(__file__))
UMGEBUNG = os.path.join(ORDNER, ".venv")
PAKETE = ("requests", "segno", "reportlab", "openpyxl", "PIL")


def python_der_umgebung():
    return os.path.join(UMGEBUNG, "Scripts", "python.exe") if os.name == "nt" else os.path.join(UMGEBUNG, "bin", "python")


def main():
    if sys.version_info < (3, 11):
        print("Songkarten braucht Python 3.11 oder neuer. Du hast %d.%d.\nLade es hier: https://www.python.org/downloads/" % sys.version_info[:2])
        return 1
    if os.name == "nt":
        # Anaconda findet seine SSL-Dateien sonst nur in der eigenen Eingabeaufforderung.
        for teil in ("Library\\mingw-w64\\bin", "Library\\bin", "DLLs"):
            os.environ["PATH"] = os.path.join(sys.base_prefix, teil) + os.pathsep + os.environ.get("PATH", "")
        os.environ["CONDA_DLL_SEARCH_MODIFICATION_ENABLE"] = "1"
    python = sys.executable
    if not all(importlib.util.find_spec(p) for p in PAKETE):
        python = python_der_umgebung()
        fertig = os.path.join(UMGEBUNG, "fertig")
        if not os.path.exists(fertig):
            print("Beim ersten Start wird Songkarten eingerichtet. Das dauert ein bis zwei Minuten ...\n", flush=True)
            try:
                subprocess.run([sys.executable, "-m", "venv", "--clear", UMGEBUNG], check=True)
                subprocess.run([python, "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "-r",
                                os.path.join(ORDNER, "requirements.txt")], check=True)
            except (subprocess.CalledProcessError, OSError) as e:
                print("\nDas Einrichten hat nicht geklappt. Prüfe das Internet und starte noch einmal.\n(%s)" % e)
                return 1
            open(fertig, "w").close()
    try:
        return subprocess.run([python, os.path.join(ORDNER, "fenster.py")] + sys.argv[1:]).returncode
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
