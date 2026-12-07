"""Extract visible-object masks from a frozen scene using one SAM 2.1 image encoding."""

import argparse
import json
from pathlib import Path

from PIL import Image

from reconstruct import digest, new_json, require, scene_plan


def prompts(entry, width, height):
    import numpy as np

    prompt = entry["sam"]
    points = np.asarray(prompt["points"], dtype=float)
    labels = np.asarray(prompt["labels"])
    require(points.ndim == 2 and points.shape[1] == 2 and labels.shape == (len(points),),
            f"Expected point pairs and one label per point: {entry['id']}")
    require(np.isin(labels, [0, 1]).all() and (labels == 1).any(),
            f"Expected positive or negative anchors with at least one positive: {entry['id']}")
    require(np.isfinite(points).all() and (points >= 0).all()
            and (points < [width, height]).all(), f"Point outside the source: {entry['id']}")
    box = np.asarray(prompt["box"], dtype=float) if "box" in prompt else None
    if box is not None:
        require(box.shape == (4,) and 0 <= box[0] < box[2] <= width
                and 0 <= box[1] < box[3] <= height, f"Invalid search box: {entry['id']}")
    return points, labels, box


def refine(rgb, mask, radius):
    import numpy as np
    from pymatting import estimate_alpha_cf
    from scipy.ndimage import binary_dilation, binary_erosion

    sure_fg = binary_erosion(mask, iterations=radius)
    sure_bg = ~binary_dilation(mask, iterations=radius)
    if not sure_fg.any() or not sure_bg.any():
        raise ValueError("Matting trimap has no known foreground or background. Use a smaller radius.")
    trimap = np.full(mask.shape, 0.5)
    trimap[sure_fg] = 1.0
    trimap[sure_bg] = 0.0
    return estimate_alpha_cf(rgb.astype(float) / 255.0, trimap)


def run(scene, checkpoint, report_dir, device, radius, only):
    import numpy as np
    import torch
    from sam2.build_sam import build_sam2
    from sam2.sam2_image_predictor import SAM2ImagePredictor

    plan = json.loads(scene.read_text(encoding="utf-8"))
    entries, _ = scene_plan(plan)
    selected = [entry for entry in entries.values()
                if entry["type"] == "object" and (not only or entry["id"] in only)]
    require(selected and set(only) <= {entry["id"] for entry in selected},
            "Choose at least one valid object ID")
    source = (scene.parent / plan["source"]).resolve()
    with Image.open(source) as image:
        width, height = image.size
        rgba = np.asarray(image.convert("RGBA"))
        rgb = rgba[:, :, :3].copy()

    require(radius >= 0, "Matting radius must be nonnegative")
    specs = [prompts(entry, width, height) for entry in selected]
    model = build_sam2("configs/sam2.1/sam2.1_hiera_t.yaml", str(checkpoint),
                       device=device, apply_postprocessing=False)
    predictor = SAM2ImagePredictor(model)
    report_dir.mkdir()
    results = []
    with torch.inference_mode():
        predictor.set_image(rgb)
        for i, (entry, (points, labels, box)) in enumerate(zip(selected, specs), 1):
            masks, scores, _ = predictor.predict(point_coords=points, point_labels=labels,
                                                  box=box, multimask_output=True)
            x, y = points.astype(int).T
            supported = [index for index, mask in enumerate(masks)
                         if np.array_equal(mask[y, x] > 0, labels == 1)]
            require(supported, f"All candidates miss required anchors: {entry['id']}")
            best = max(supported, key=lambda index: scores[index])
            mask = masks[best] > 0
            alpha = refine(rgb, mask, radius) if radius else mask
            alpha = np.minimum(np.rint(np.clip(alpha, 0, 1) * 255), rgba[:, :, 3]).astype("uint8")
            require(alpha.any(), f"Empty candidate: {entry['id']}")
            require(np.array_equal(alpha[y, x] > 0, labels == 1),
                    f"Matting or input transparency invalidated an anchor: {entry['id']}")
            destination = report_dir / f"mask-{i}.png"
            Image.fromarray(alpha).save(destination)
            results.append({"id": entry["id"], "mask": str(destination), "sha256": digest(destination),
                            "score": float(scores[best])})
    new_json(report_dir / "report.json",
             {"sourceSha256": digest(source), "sceneSha256": digest(scene),
              "checkpointSha256": digest(checkpoint), "device": device, "results": results})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scene", type=Path)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("report_dir", type=Path)
    parser.add_argument("--device", choices=("cpu", "mps", "cuda"), default="cpu")
    parser.add_argument("--matting-radius", type=int, default=0)
    parser.add_argument("--only", action="append", default=[])
    args = parser.parse_args()
    try:
        run(args.scene.resolve(), args.checkpoint.resolve(), args.report_dir.resolve(),
            args.device, args.matting_radius, args.only)
    except (ImportError, OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(1, f"segment: {exc}\n")


if __name__ == "__main__":
    main()
