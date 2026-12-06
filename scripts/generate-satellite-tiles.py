#!/usr/bin/env python3
"""Prepare the bundled offline NASA satellite layer for the DUS custom map.

The input is the `tiles` directory from @freetiler/nasa-bluemarble 1.0.17.
That package contains NASA BlueMarble_ShadedRelief_Bathymetry Web Mercator
JPEG tiles through zoom 7. Pillow is required only while rebuilding assets.

Usage:
  python generate-satellite-tiles.py <source-tiles> <output-directory>
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
from pathlib import Path

from PIL import Image

WEST, SOUTH, EAST, NORTH = 14.0, 38.0, 60.0, 61.0
MAP_WIDTH, MAP_HEIGHT = 1600, 1000
SOURCE_ZOOM = 7
SOURCE_TILE_SIZE = 256
TILE_SIZE = 512
MAX_NATIVE_ZOOM = 3


def world_pixel_x(longitude: float) -> float:
    return (longitude + 180.0) / 360.0 * (2**SOURCE_ZOOM) * SOURCE_TILE_SIZE


def world_pixel_y(latitude: float) -> float:
    radians = math.radians(latitude)
    normalized = (1.0 - math.asinh(math.tan(radians)) / math.pi) / 2.0
    return normalized * (2**SOURCE_ZOOM) * SOURCE_TILE_SIZE


def source_mosaic(source: Path) -> Image.Image:
    left = world_pixel_x(WEST)
    right = world_pixel_x(EAST)
    top = world_pixel_y(NORTH)
    bottom = world_pixel_y(SOUTH)
    first_x = math.floor(left / SOURCE_TILE_SIZE)
    last_x = math.ceil(right / SOURCE_TILE_SIZE) - 1
    first_y = math.floor(top / SOURCE_TILE_SIZE)
    last_y = math.ceil(bottom / SOURCE_TILE_SIZE) - 1

    mosaic = Image.new(
        "RGB",
        (
            (last_x - first_x + 1) * SOURCE_TILE_SIZE,
            (last_y - first_y + 1) * SOURCE_TILE_SIZE,
        ),
    )
    for x in range(first_x, last_x + 1):
        for y in range(first_y, last_y + 1):
            tile_path = source / str(SOURCE_ZOOM) / str(x) / f"{y}.jpeg"
            if not tile_path.is_file():
                raise FileNotFoundError(f"Missing NASA source tile: {tile_path}")
            with Image.open(tile_path) as tile:
                mosaic.paste(
                    tile.convert("RGB"),
                    ((x - first_x) * SOURCE_TILE_SIZE, (y - first_y) * SOURCE_TILE_SIZE),
                )

    crop_box = (
        round(left - first_x * SOURCE_TILE_SIZE),
        round(top - first_y * SOURCE_TILE_SIZE),
        round(right - first_x * SOURCE_TILE_SIZE),
        round(bottom - first_y * SOURCE_TILE_SIZE),
    )
    return mosaic.crop(crop_box)


def write_zoom(source: Image.Image, output: Path, zoom: int, quality: int) -> int:
    scale = 2**zoom
    width = MAP_WIDTH * scale
    height = MAP_HEIGHT * scale
    columns = math.ceil(width / TILE_SIZE)
    rows = math.ceil(height / TILE_SIZE)
    top_padding = rows * TILE_SIZE - height
    rendered = source.resize((width, height), Image.Resampling.LANCZOS)

    count = 0
    for x in range(columns):
        tile_directory = output / str(zoom) / str(x)
        tile_directory.mkdir(parents=True, exist_ok=True)
        for row in range(rows):
            global_top = row * TILE_SIZE - top_padding
            source_top = max(0, global_top)
            source_bottom = min(height, global_top + TILE_SIZE)
            source_left = x * TILE_SIZE
            source_right = min(width, source_left + TILE_SIZE)

            tile = Image.new("RGBA", (TILE_SIZE, TILE_SIZE), (0, 0, 0, 0))
            if source_right > source_left and source_bottom > source_top:
                region = rendered.crop(
                    (source_left, source_top, source_right, source_bottom)
                ).convert("RGBA")
                tile.paste(region, (0, source_top - global_top))
            tile.save(
                tile_directory / f"{-rows + row}.webp",
                "WEBP",
                quality=quality,
                method=6,
                exact=True,
            )
            count += 1
    rendered.close()
    return count


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path, help="Source package tiles directory")
    parser.add_argument("output", type=Path, help="Destination for DUS WebP tiles")
    parser.add_argument("--quality", type=int, default=88)
    args = parser.parse_args()
    if not 1 <= args.quality <= 100:
        raise SystemExit("--quality must be between 1 and 100")

    source = args.source.resolve()
    output = args.output.resolve()
    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)

    image = source_mosaic(source)
    print(f"NASA regional source: {image.width}x{image.height}")
    tile_count = 0
    for zoom in range(MAX_NATIVE_ZOOM + 1):
        print(f"Rendering satellite zoom {zoom}")
        tile_count += write_zoom(image, output, zoom, args.quality)
    image.close()

    manifest = {
        "width": MAP_WIDTH,
        "height": MAP_HEIGHT,
        "tileSize": TILE_SIZE,
        "minNativeZoom": 0,
        "maxNativeZoom": MAX_NATIVE_ZOOM,
        "tileCount": tile_count,
        "source": "NASA BlueMarble_ShadedRelief_Bathymetry",
        "sourcePackage": "@freetiler/nasa-bluemarble@1.0.17",
        "sourceZoom": SOURCE_ZOOM,
        "bounds": {"west": WEST, "south": SOUTH, "east": EAST, "north": NORTH},
    }
    (output / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {tile_count} tiles to {output}")


if __name__ == "__main__":
    main()
