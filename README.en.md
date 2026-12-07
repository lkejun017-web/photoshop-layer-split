# Photoshop Layer Split for Codex

[简体中文](README.md)

Turn a flat poster, product image, comic, or photo into an editable Photoshop PSD. Move subjects independently, edit the text directly, and reveal a reconstructed background when you move an object. The `photoshop-layer-split` Skill includes both workflows.

| Workflow | What it does |
| --- | --- |
| **Basic separation** | Separates subjects, readable text, and the background. Uses Photoshop selections, masks, and retouching tools as needed, with priority given to preserving visible source pixels. |
| **Full reconstruction** | Identifies complete objects and their stacking order. Extracts visible regions with SAM2 or reviewed Photoshop masks, then generates complete transparent layers for objects that are genuinely occluded. Rebuilds the background and native text, exports a grouped PSD, and verifies it with an independent PSD parser. |

## Install or update

Ask Codex:

> Use skill-installer to install or update the `photoshop-layer-split` subdirectory from the GitHub repository `lkejun017-web/photoshop-layer-split`.

Open the image in desktop Photoshop, then start a new Codex chat and use one of these prompts:

- **Basic separation:** Use `$photoshop-layer-split` to separate the subjects, readable text, and background in my current image, then save a new layered PSD.
- **Full reconstruction:** Use `$photoshop-layer-split` to fully reconstruct this poster. Map the occlusions, rebuild the hidden parts, recreate the text as editable layers, and export and verify the PSD.

## Requirements

- **Basic separation** requires desktop Photoshop. The bundled local MCP bridge uses Node.js 18 or later and requires no npm packages. macOS may ask for automation permission on first use.
- **Full reconstruction** also requires Python and the PSD parsing dependencies. SAM2 needs its own runtime and checkpoint when selected. Generative repair for complex occlusions or backgrounds depends on the image-editing tools available in the Codex session. See the [full reconstruction guide (Chinese)](photoshop-layer-split/references/reconstruction.md).
- The bridge connects through Apple Events on macOS and PowerShell with Photoshop COM on Windows. The Windows path is awaiting testing on a Windows machine. Run only trusted local JSX scripts with `run_jsx`.

When full reconstruction uses generated content, the delivery notes identify the affected layers and describe any font substitutions or visible differences.
