"""Make a Windows source release from the files selected for distribution."""

import argparse
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "scripts" / "source-files.txt"


def build_archive():
    names = MANIFEST.read_text(encoding="utf-8").splitlines()
    if "LICENSE" not in names:
        raise ValueError("Include the project license in scripts/source-files.txt")
    seen = set()
    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        for name in names:
            parts = name.split("/")
            if any(part in {"", ".", "..", ".git"} for part in parts) or "\\" in name or ":" in name:
                raise ValueError(f"Invalid release path: {name}")
            if name.casefold() in seen:
                raise ValueError(f"Duplicate release path: {name}")
            seen.add(name.casefold())
            path = ROOT.joinpath(*parts)
            if path.resolve(strict=True) != path or not path.is_file():
                raise ValueError(f"Expected a regular project file: {name}")
            entry = ZipInfo(f"eMmo/{name}")
            entry.compress_type = ZIP_DEFLATED
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes())
    return buffer.getvalue()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New .zip file to create")
    output = parser.parse_args().output
    try:
        data = build_archive()
        with output.open("xb") as target:
            target.write(data)
    except (ValueError, OSError) as error:
        parser.exit(1, f"{error}\n")
