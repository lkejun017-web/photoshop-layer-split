// Load with $.evalFile, then call assembleLayers(plan). Layers are back-to-front.
// A full-canvas clean background supplies the document's profile, resolution and size.
function assembleLayers(plan) {
    var output = File(plan.output);
    if (output.exists || !/\.psd$/i.test(output.name)) throw Error("Choose a new .psd path");
    if (!output.parent.exists) throw Error("Create the output folder first");
    var savedDialogs = app.displayDialogs, savedUnits = app.preferences.rulerUnits;
    var original = app.documents.length ? app.activeDocument : null;
    var doc = null;
    function openCopy(path) {
        var f = File(path);
        if (!f.exists) throw Error("Missing asset: " + path);
        for (var i = 0; i < app.documents.length; i++) {
            var source = app.documents[i], same = false;
            try { same = source.fullName.fsName === f.fsName; } catch (_) {}
            if (same) return source.duplicate();
        }
        return app.open(f);
    }
    try {
        app.displayDialogs = DialogModes.NO;
        app.preferences.rulerUnits = Units.PIXELS;
        var bg = openCopy(plan.background);
        try { doc = bg.duplicate("Layered artwork", true); }
        finally { bg.close(SaveOptions.DONOTSAVECHANGES); }
        app.activeDocument = doc;
        doc.activeLayer.name = plan.backgroundName || "Background";
        function addLayer(item, parent) {
            var layer;
            if (item.type === "group") {
                layer = parent.layerSets.add();
                layer.name = item.name;
                for (var i = 0; i < item.layers.length; i++) addLayer(item.layers[i], layer);
                return;
            }
            if (item.type === "text") {
                layer = parent.artLayers.add();
                layer.kind = LayerKind.TEXT;
                var t = layer.textItem;
                t.contents = item.text;
                if (item.font) t.font = item.font;
                t.size = UnitValue(item.sizePt, "pt");
                t.position = [UnitValue(item.x, "px"), UnitValue(item.y, "px")];
                var color = new SolidColor();
                color.rgb.hexValue = item.color || "000000";
                t.color = color;
            } else if (item.type === "pixel") {
                var asset = openCopy(item.path);
                try {
                    // x,y denote the top-left visible pixel, even for padded PNGs.
                    layer = asset.activeLayer.duplicate(parent, ElementPlacement.PLACEATBEGINNING);
                } finally { asset.close(SaveOptions.DONOTSAVECHANGES); }
                app.activeDocument = doc;
                var bounds = layer.bounds;
                layer.translate(UnitValue(item.x - bounds[0].as("px"), "px"),
                                UnitValue(item.y - bounds[1].as("px"), "px"));
            } else throw Error("Unknown layer type: " + item.type);
            layer.name = item.name;
            if (item.opacity !== undefined) layer.opacity = item.opacity;
            if (item.blend === "multiply") layer.blendMode = BlendMode.MULTIPLY;
            if (item.blend === "screen") layer.blendMode = BlendMode.SCREEN;
            doc.activeLayer = layer;
        }
        for (var i = 0; i < plan.layers.length; i++) addLayer(plan.layers[i], doc);
        var opts = new PhotoshopSaveOptions();
        opts.layers = true;
        opts.embedColorProfile = true;
        doc.saveAs(output, opts, true, Extension.LOWERCASE);
        return output.fsName;
    } finally {
        try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); }
        finally {
            app.preferences.rulerUnits = savedUnits;
            app.displayDialogs = savedDialogs;
            if (original) app.activeDocument = original;
        }
    }
}
