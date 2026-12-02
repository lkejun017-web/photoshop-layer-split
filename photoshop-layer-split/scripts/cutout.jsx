// Extract source pixels from the active document. Coordinates are original pixels.
// rings[0] is the outside contour. Additional rings are transparent holes.
function exportCutout(rings, path) {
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
        var bounds = doc.selection.bounds;
        doc.selection.invert();
        doc.selection.clear();
        doc.selection.deselect();
        doc.saveAs(file, new PNGSaveOptions(), true, Extension.LOWERCASE);
        return [bounds[0].as("px"), bounds[1].as("px")];
    } finally {
        if (doc) doc.close(SaveOptions.DONOTSAVECHANGES);
        app.activeDocument = source;
        app.preferences.rulerUnits = units;
    }
}
