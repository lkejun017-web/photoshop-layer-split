"""Validate a scene, prepare Photoshop assets, and independently read back its PSD."""

import argparse
import hashlib
import json
import math
from pathlib import Path

from PIL import Image, ImageChops


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def new_json(path, data):
    with Path(path).open("x", encoding="utf-8") as stream:
        json.dump(data, stream, ensure_ascii=False, indent=2, allow_nan=False)


def digest(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write_png(image, path, metadata):
    options = {key: metadata[key] for key in ("icc_profile", "dpi") if metadata.get(key)}
    with path.open("xb") as stream:
        image.save(stream, format="PNG", **options)


def coordinate(value):
    return type(value) in (int, float) and math.isfinite(value)


def scene_plan(plan):
    entries = {}
    for key in plan["backToFront"]:
        require(isinstance(key, str) and key, "Expected a nonempty layer ID")
        require(key not in entries, f"Repeated layer ID: {key}")
        entries[key] = None
    for entry in plan["entries"]:
        key = entry["id"]
        require(key in entries and entries[key] is None, f"Unexpected or repeated layer: {key}")
        require(entry["type"] in ("object", "text"), f"Invalid layer type: {key}")
        require(isinstance(entry["name"], str) and entry["name"].strip(), f"Missing name: {key}")
        if entry["type"] == "text":
            require(isinstance(entry["text"], str) and entry["text"].strip(), f"Missing text: {key}")
            require(all(coordinate(entry[field]) for field in ("x", "y", "sizePt"))
                    and entry["sizePt"] > 0, f"Invalid typography coordinates or size: {key}")
            opacity = entry.get("opacity", 100)
            require(coordinate(opacity) and 0 <= opacity <= 100, f"Invalid opacity: {key}")
            require(entry.get("blend", "normal") in ("normal", "multiply", "screen"),
                    f"Unsupported blend mode: {key}")
            color = entry.get("color", "000000")
            require(isinstance(color, str) and len(color) == 6
                    and all(c in "0123456789abcdefABCDEF" for c in color), f"Invalid color: {key}")
        entries[key] = entry
    require(entries and all(entries.values()), "Every layer needs one entry and one position")
    indexes = {key: index for index, key in enumerate(entries)}
    targets = {}
    for edge in plan["occludes"]:
        front, behind = edge["front"], edge["behind"]
        require(front in entries and behind in entries and indexes[front] > indexes[behind]
                and entries[behind]["type"] == "object", f"Invalid occlusion: {front} → {behind}")
        fronts = targets.setdefault(behind, [])
        require(front not in fronts, f"Repeated occlusion: {front} → {behind}")
        fronts.append(front)
    return entries, targets


def aligned_asset(path, size, mode):
    with Image.open(path) as image:
        require(image.size == size and image.mode == mode, f"Expected {size} {mode}: {path}")
        return image.copy()


def binary(mask):
    return mask.point(lambda value: 255 if value else 0)


def intersection(left, right):
    return ImageChops.darker(left, right)


def count(mask):
    return binary(mask).histogram()[255]


def prepare(plan_path, asset_dir, design_path):
    plan = read_json(plan_path)
    entries, targets = scene_plan(plan)
    resolve = lambda path: (plan_path.parent / path).resolve()
    source_path = resolve(plan["source"])
    with Image.open(source_path) as image:
        require(image.format == "PNG" and image.mode in ("RGB", "RGBA"),
                "Source must be an orientation-normalized RGB(A) PNG")
        source = image.convert("RGBA")
        metadata = image.info.copy()

    masks = {}
    foreground = Image.new("L", source.size)
    input_hashes = {str(source_path): digest(source_path)}
    for key, entry in entries.items():
        mask_path = resolve(entry["visibleMask"])
        mask = aligned_asset(mask_path, source.size, "L")
        require(mask.getbbox(), f"Empty visible mask: {key}")
        masks[key] = mask
        input_hashes[str(mask_path)] = digest(mask_path)
        foreground = ImageChops.lighter(foreground, mask)

    repair_path = resolve(plan["backgroundRepairMask"])
    repair = aligned_asset(repair_path, source.size, "L")
    require(not ImageChops.subtract(binary(foreground), binary(repair)).getbbox(),
            "The background repair mask must cover all visible foreground")
    background_path = resolve(plan["backgroundCandidate"])
    background = aligned_asset(background_path, source.size, "RGBA")
    background = Image.composite(background, source, repair)
    for path in (repair_path, background_path):
        input_hashes[str(path)] = digest(path)

    asset_dir.mkdir()
    bg_path = asset_dir / "background.png"
    write_png(background, bg_path, metadata)
    layers = []
    used_candidates = set()
    used_jobs = set()
    generated = []
    for i, (key, entry) in enumerate(entries.items()):
        name = entry["name"]
        if entry["type"] == "text":
            text_fields = ("type", "name", "text", "x", "y", "sizePt", "color", "font", "opacity", "blend")
            text = {field: entry[field] for field in text_fields if field in entry}
            text["text"] = text["text"].replace("\r\n", "\n").replace("\r", "\n").replace("\n", "\r")
            layers.append(text)
            continue

        if key in targets:
            completion = entry["completion"]
            full_path = resolve(completion["path"])
            job, provenance = completion["taskId"], completion["provenance"]
            require(all(isinstance(value, str) and value.strip() for value in (job, provenance)),
                    f"Missing generation task ID or provenance: {key}")
            asset = aligned_asset(full_path, source.size, "RGBA")
            asset_hash = digest(full_path)
            candidate_alpha = asset.getchannel("A")
            asset_identity = hashlib.sha256(
                asset.tobytes() + bytes(str(asset.size), "ascii")
            ).hexdigest()
            require(asset_identity not in used_candidates and job not in used_jobs,
                    f"Generation job or candidate reused: {key}")
            used_candidates.add(asset_identity)
            used_jobs.add(job)
            support = Image.new("L", source.size)
            for front in targets[key]:
                support = ImageChops.lighter(support, masks[front])
            coverage = count(intersection(candidate_alpha, masks[key])) / count(masks[key])
            require(coverage >= 0.9, f"Generated candidate misses the visible outline: {key} ({coverage:.0%})")
            require(count(intersection(candidate_alpha, support)) > 0,
                    f"Generated candidate has no pixels behind its occluders: {key}")
            input_hashes[str(full_path)] = asset_hash
            generated.append({"object": key, "taskId": job, "provenance": provenance,
                              "visibleCoverage": coverage})
        else:
            require("completion" not in entry, f"Unexpected generated candidate: {key}")
            asset = source.copy()
            asset.putalpha(intersection(source.getchannel("A"), masks[key]))

        bounds = asset.getchannel("A").getbbox()
        require(bounds is not None, f"Object has no visible pixels: {key}")
        path = asset_dir / f"object-{i + 1}.png"
        write_png(asset.crop(bounds), path, metadata)
        layers.append({"type": "group", "name": name,
                       "layers": [{"type": "pixel", "name": name, "path": str(path),
                                   "x": bounds[0], "y": bounds[1], "sha256": digest(path)}]})

    new_json(design_path, {"background": str(bg_path), "backgroundSha256": digest(bg_path),
                          "backgroundName": "背景", "size": source.size, "layers": layers,
                          "source": str(source_path), "inputSha256": input_hashes,
                          "occludes": plan["occludes"], "generated": generated})


def photoshop_driver(design_path, output_path, driver_path):
    plan = read_json(design_path)
    require(not output_path.exists() and output_path.suffix.lower() == ".psd",
            "Choose a new .psd output path")
    for path, expected in plan["inputSha256"].items():
        require(digest(path) == expected, f"Input changed since preparation: {path}")
    require(digest(plan["background"]) == plan["backgroundSha256"], "Background changed")
    for layer in plan["layers"]:
        if layer["type"] == "group":
            for child in layer["layers"]:
                require(digest(child["path"]) == child["sha256"], f"Asset changed: {child['path']}")
    plan["output"] = str(output_path)
    helper = Path(__file__).resolve().with_name("assemble.jsx")
    with driver_path.open("x", encoding="ascii") as stream:
        stream.write("$.evalFile(File(" + json.dumps(str(helper)) + "));\n")
        stream.write("assembleLayers(" + json.dumps(plan) + ");\n")


def check_pixels(layer, item, full_canvas=False):
    path = item["path"]
    require(digest(path) == item["sha256"], f"Reference asset changed: {path}")
    with Image.open(path) as reference:
        expected = reference.convert("RGBA")
    pixels = layer.topil()
    if full_canvas:
        actual = Image.new("RGBA", expected.size)
        if pixels is not None:
            x, y = layer.offset
            require(x >= 0 and y >= 0 and x + pixels.width <= expected.width
                    and y + pixels.height <= expected.height, f"Background is outside the canvas: {layer.name}")
            actual.paste(pixels.convert("RGBA"), (x, y))
    else:
        require(pixels is not None and layer.offset == (item["x"], item["y"])
                and pixels.size == expected.size, f"Pixel bounds changed: {layer.name}")
        actual = pixels.convert("RGBA")
    alpha = expected.getchannel("A")
    require(not ImageChops.difference(alpha, actual.getchannel("A")).getbbox(),
            f"Alpha changed: {layer.name}")
    coverage = binary(alpha)
    for channel in ("R", "G", "B"):
        difference = ImageChops.difference(expected.getchannel(channel), actual.getchannel(channel))
        require(not intersection(difference, coverage).getbbox(), f"RGB changed: {layer.name}")


def verify(design_path, psd_path):
    from psd_tools import PSDImage

    plan = read_json(design_path)
    psd = PSDImage.open(psd_path)
    require(psd.size == tuple(plan["size"]), "PSD canvas size differs from the reference")
    expected = [{"name": plan["backgroundName"], "type": "pixel", "path": plan["background"],
                 "sha256": plan["backgroundSha256"], "x": 0, "y": 0}, *plan["layers"]]

    def check(group, items):
        require(len(group) == len(items), f"Layer count differs in {getattr(group, 'name', 'PSD')}")
        for layer, item in zip(group, items):
            require(layer.name == item["name"], f"Unexpected layer or order: {layer.name}")
            if item["type"] == "group":
                require(layer.is_group(), f"Missing group: {layer.name}")
                check(layer, item["layers"])
            elif item["type"] == "text":
                require(layer.kind == "type" and layer.text.rstrip("\x00") == item["text"],
                        f"Editable text differs: {layer.name}")
                require(abs(layer.opacity - item.get("opacity", 100) * 2.55) <= 1,
                        f"Text opacity differs: {layer.name}")
                require(layer.blend_mode.name.lower() == item.get("blend", "normal"),
                        f"Text blend mode differs: {layer.name}")
            else:
                require(layer.kind == "pixel", f"Expected a pixel layer: {layer.name}")
                check_pixels(layer, item, full_canvas=item is expected[0])
    check(psd, expected)
    print(json.dumps({"passed": True, "layers": sum(1 for _ in psd.descendants()),
                      "generated": plan["generated"]}, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for command, arguments in (("prepare", ("scene", "assets", "design")),
                               ("driver", ("design", "output", "jsx")),
                               ("verify", ("design", "psd"))):
        sub = commands.add_parser(command)
        for argument in arguments:
            sub.add_argument(argument, type=lambda value: Path(value).resolve())
    args = parser.parse_args()
    try:
        if args.command == "prepare":
            prepare(args.scene, args.assets, args.design)
        elif args.command == "driver":
            photoshop_driver(args.design, args.output, args.jsx)
        else:
            verify(args.design, args.psd)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(1, f"{args.command}: {exc}\n")


if __name__ == "__main__":
    main()
