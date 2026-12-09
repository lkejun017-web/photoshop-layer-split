// Extract source pixels from the active document. Coordinates are original pixels.
// rings[0] is the outside contour. Additional rings are transparent holes.
// Returns the visible pixels' top-left position for assembleLayers.
function exportCutout(rings, path) {
    if (!rings || !rings.length) throw Error("Provide an outer contour");
    var file = File(path);
    if (file.exists || !/\.png$/i.test(file.name)) throw Error("Choose a new .png path");
    var units = app.preferences.rulerUnits, source = app.activeDocument, doc;
    try {
        app.preferences.rulerUnits = Units.PIXELS;
        doc = source.duplicate("Cutout working copy", true);
        var layer = doc.activeLayer;
        if (layer.isBackgroundLayer) layer.isBackgroundLayer = false;
        for (var i = 0; i < rings.length; i++) {
            doc.selection.select(rings[i], i ? SelectionType.DIMINISH : SelectionType.REPLACE, 0, true);
        }
        // Validate that the original selection exists before checking its inverse.
        var selected = doc.selection.bounds;
        var coversCanvas = selected[0].as("px") === 0 && selected[1].as("px") === 0 &&
            selected[2].as("px") === doc.width.as("px") && selected[3].as("px") === doc.height.as("px");
        var hasOutside = true;
        try {
            doc.selection.invert();
            var outside = doc.selection.bounds;
        } catch (error) {
            if (!coversCanvas) throw error;
            hasOutside = false;
        }
        if (hasOutside) doc.selection.clear();
        doc.selection.deselect();
        var bounds = layer.bounds;
        if (bounds[2].as("px") <= bounds[0].as("px") || bounds[3].as("px") <= bounds[1].as("px")) {
            throw Error("The selection contains no visible pixels");
        }
        doc.saveAs(file, new PNGSaveOptions(), true, Extension.LOWERCASE);
        return [bounds[0].as("px"), bounds[1].as("px")];
    } finally {
        if (doc) doc.close(SaveOptions.DONOTSAVECHANGES);
        app.activeDocument = source;
        app.preferences.rulerUnits = units;
    }
}
