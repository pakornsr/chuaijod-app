package com.slipnote.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.util.Size;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import com.googlecode.tesseract.android.TessBaseAPI;

import org.json.JSONException;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

@CapacitorPlugin(
    name = "SlipAlbum",
    permissions = {
        @Permission(
            alias = "photos",
            strings = { Manifest.permission.READ_MEDIA_IMAGES }
        ),
        @Permission(
            alias = "legacyStorage",
            strings = { Manifest.permission.READ_EXTERNAL_STORAGE }
        )
    }
)
public class SlipAlbumPlugin extends Plugin {

    private static final String TAG = "SlipAlbumPlugin";
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private BarcodeScanner barcodeScanner;
    private TextRecognizer textRecognizer;
    private TessBaseAPI tessApi;
    private boolean tessInitialized = false;

    private static final Pattern BANK_ALBUM_PATTERN = Pattern.compile(
        "(k\\s*plus|kplus|kbank|kasikorn|make\\s*by|make|scb|krungthai|ktb|paotang|bualuang|bangkok\\s*bank|bbl|ttb|krungsri|kma|mymo|gsb|truemoney|shopeepay|line\\s*bk|slip|สลิป|promptpay|screenshot|line|download)",
        Pattern.CASE_INSENSITIVE
    );

    private BarcodeScanner getBarcodeScanner() {
        if (barcodeScanner == null) {
            BarcodeScannerOptions opts = new BarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
                .build();
            barcodeScanner = BarcodeScanning.getClient(opts);
        }
        return barcodeScanner;
    }

    private TextRecognizer getTextRecognizer() {
        if (textRecognizer == null) {
            textRecognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        }
        return textRecognizer;
    }

    private synchronized TessBaseAPI getThaiTesseract() {
        if (tessInitialized && tessApi != null) {
            return tessApi;
        }
        try {
            File dataDir = new File(getContext().getFilesDir(), "tesseract");
            File tessDataDir = new File(dataDir, "tessdata");
            if (!tessDataDir.exists()) {
                tessDataDir.mkdirs();
            }

            copyAssetIfMissing("tessdata/tha.traineddata", new File(tessDataDir, "tha.traineddata"));
            copyAssetIfMissing("tessdata/eng.traineddata", new File(tessDataDir, "eng.traineddata"));

            TessBaseAPI api = new TessBaseAPI();
            boolean ok = api.init(dataDir.getAbsolutePath(), "tha+eng");
            if (ok) {
                api.setPageSegMode(TessBaseAPI.PageSegMode.PSM_AUTO);
                tessApi = api;
                tessInitialized = true;
                return tessApi;
            } else {
                api.recycle();
                Log.e(TAG, "Tesseract init failed");
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to init Thai Tesseract", e);
        }
        return null;
    }

    private void copyAssetIfMissing(String assetPath, File outFile) throws IOException {
        if (outFile.exists() && outFile.length() > 100_000) {
            return;
        }
        AssetManager assets = getContext().getAssets();
        try (InputStream is = assets.open(assetPath);
             FileOutputStream fos = new FileOutputStream(outFile)) {
            byte[] buf = new byte[16384];
            int len;
            while ((len = is.read(buf)) > 0) {
                fos.write(buf, 0, len);
            }
        }
    }

    private String resolvePhotoPermissionStatus() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_MEDIA_IMAGES)
                == PackageManager.PERMISSION_GRANTED) {
                return "granted";
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                && ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
                == PackageManager.PERMISSION_GRANTED) {
                return "limited";
            }
            return "prompt";
        } else {
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED) {
                return "granted";
            }
            return "prompt";
        }
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("status", resolvePhotoPermissionStatus());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        String current = resolvePhotoPermissionStatus();
        if ("granted".equals(current)) {
            JSObject ret = new JSObject();
            ret.put("status", "granted");
            call.resolve(ret);
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requestPermissionForAlias("photos", call, "photosPermissionCallback");
        } else {
            requestPermissionForAlias("legacyStorage", call, "photosPermissionCallback");
        }
    }

    @PermissionCallback
    private void photosPermissionCallback(PluginCall call) {
        String status = resolvePhotoPermissionStatus();
        JSObject ret = new JSObject();
        ret.put("status", "prompt".equals(status) ? "denied" : status);
        call.resolve(ret);
    }

    private static class AlbumBucket {
        String bucketId;
        String name;
        String relativePath;
        int count;
        long latestDateAdded;
        long coverMediaId;
    }

    @PluginMethod
    public void listAlbums(PluginCall call) {
        executor.execute(() -> {
            try {
                ContentResolver resolver = getContext().getContentResolver();
                List<String> projList = new ArrayList<>();
                projList.add(MediaStore.Images.Media._ID);
                projList.add(MediaStore.Images.Media.BUCKET_ID);
                projList.add(MediaStore.Images.Media.BUCKET_DISPLAY_NAME);
                projList.add(MediaStore.Images.Media.DATE_ADDED);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    projList.add(MediaStore.Images.Media.RELATIVE_PATH);
                }
                String[] projection = projList.toArray(new String[0]);

                Map<String, AlbumBucket> bucketMap = new LinkedHashMap<>();

                try (Cursor cursor = resolver.query(
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                    projection,
                    null,
                    null,
                    MediaStore.Images.Media.DATE_ADDED + " DESC"
                )) {
                    if (cursor != null) {
                        int idIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID);
                        int bucketIdIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_ID);
                        int bucketNameIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_DISPLAY_NAME);
                        int dateIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED);
                        int relPathIdx = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                            ? cursor.getColumnIndex(MediaStore.Images.Media.RELATIVE_PATH)
                            : -1;

                        while (cursor.moveToNext()) {
                            String bucketId = cursor.getString(bucketIdIdx);
                            if (bucketId == null) continue;

                            AlbumBucket bucket = bucketMap.get(bucketId);
                            if (bucket == null) {
                                bucket = new AlbumBucket();
                                bucket.bucketId = bucketId;
                                String displayName = cursor.getString(bucketNameIdx);
                                bucket.name = (displayName != null && !displayName.isEmpty()) ? displayName : "อัลบั้มรูปภาพ";
                                bucket.relativePath = relPathIdx >= 0 && cursor.getString(relPathIdx) != null
                                    ? cursor.getString(relPathIdx)
                                    : bucket.name;
                                bucket.latestDateAdded = cursor.getLong(dateIdx);
                                bucket.coverMediaId = cursor.getLong(idIdx);
                                bucket.count = 1;
                                bucketMap.put(bucketId, bucket);
                            } else {
                                bucket.count += 1;
                            }
                        }
                    }
                }

                JSArray albumsArr = new JSArray();
                int thumbCount = 0;
                for (AlbumBucket b : bucketMap.values()) {
                    JSObject obj = new JSObject();
                    obj.put("bucketId", b.bucketId);
                    obj.put("name", b.name);
                    obj.put("relativePath", b.relativePath);
                    obj.put("count", b.count);
                    obj.put("latestDateAdded", b.latestDateAdded);
                    boolean likely = BANK_ALBUM_PATTERN.matcher(b.name + " " + b.relativePath).find();
                    obj.put("isLikelySlipAlbum", likely);

                    if (thumbCount < 40) {
                        String thumb = loadThumbnailDataUrl(resolver, b.coverMediaId);
                        if (thumb != null) {
                            obj.put("coverDataUrl", thumb);
                        }
                        thumbCount += 1;
                    }
                    albumsArr.put(obj);
                }

                JSObject ret = new JSObject();
                ret.put("albums", albumsArr);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("ไม่สามารถอ่านรายการอัลบั้มได้: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void listAlbumImages(PluginCall call) {
        JSArray bucketIdsArr = call.getArray("bucketIds");
        if (bucketIdsArr == null || bucketIdsArr.length() == 0) {
            JSObject ret = new JSObject();
            ret.put("images", new JSArray());
            call.resolve(ret);
            return;
        }

        long sinceSec = call.getLong("sinceTimestampSec", 0L);
        int limit = Math.min(Math.max(call.getInt("limit", 80), 1), 250);

        List<String> bucketIds = new ArrayList<>();
        for (int i = 0; i < bucketIdsArr.length(); i++) {
            try {
                String bid = bucketIdsArr.getString(i);
                if (bid != null && !bid.isEmpty()) bucketIds.add(bid);
            } catch (JSONException ignored) {
            }
        }

        if (bucketIds.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("images", new JSArray());
            call.resolve(ret);
            return;
        }

        executor.execute(() -> {
            try {
                ContentResolver resolver = getContext().getContentResolver();
                String[] projection = new String[] {
                    MediaStore.Images.Media._ID,
                    MediaStore.Images.Media.DISPLAY_NAME,
                    MediaStore.Images.Media.BUCKET_ID,
                    MediaStore.Images.Media.BUCKET_DISPLAY_NAME,
                    MediaStore.Images.Media.DATE_ADDED,
                    MediaStore.Images.Media.DATE_TAKEN,
                    MediaStore.Images.Media.MIME_TYPE
                };

                StringBuilder placeholders = new StringBuilder();
                List<String> args = new ArrayList<>();
                for (int i = 0; i < bucketIds.size(); i++) {
                    if (i > 0) placeholders.append(",");
                    placeholders.append("?");
                    args.add(bucketIds.get(i));
                }

                String selection = MediaStore.Images.Media.BUCKET_ID + " IN (" + placeholders + ")";
                if (sinceSec > 0) {
                    selection += " AND " + MediaStore.Images.Media.DATE_ADDED + " >= ?";
                    args.add(String.valueOf(sinceSec));
                }

                JSArray imagesArr = new JSArray();
                try (Cursor cursor = resolver.query(
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                    projection,
                    selection,
                    args.toArray(new String[0]),
                    MediaStore.Images.Media.DATE_ADDED + " DESC"
                )) {
                    if (cursor != null) {
                        int idIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID);
                        int nameIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME);
                        int bucketIdIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_ID);
                        int bucketNameIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_DISPLAY_NAME);
                        int dateAddedIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED);
                        int dateTakenIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_TAKEN);
                        int mimeIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.MIME_TYPE);

                        int count = 0;
                        while (cursor.moveToNext() && count < limit) {
                            long id = cursor.getLong(idIdx);
                            long dateTaken = cursor.getLong(dateTakenIdx);
                            if (dateTaken <= 0) {
                                dateTaken = cursor.getLong(dateAddedIdx) * 1000L;
                            }
                            JSObject item = new JSObject();
                            item.put("mediaId", String.valueOf(id));
                            item.put("displayName", cursor.getString(nameIdx));
                            item.put("bucketId", cursor.getString(bucketIdIdx));
                            item.put("bucketName", cursor.getString(bucketNameIdx));
                            item.put("dateTaken", dateTaken);
                            String mime = cursor.getString(mimeIdx);
                            item.put("mimeType", mime != null ? mime : "image/jpeg");
                            imagesArr.put(item);
                            count += 1;
                        }
                    }
                }

                JSObject ret = new JSObject();
                ret.put("images", imagesArr);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("ไม่สามารถดึงรูปจากอัลบั้มได้: " + e.getMessage(), e);
            }
        });
    }

    /**
     * Native 3-Layer On-Device Mobile Banking Slip Scanner:
     * 1. Google ML Kit Barcode Scanning -> decodes Thai BOT Mini-QR (bank + ref ID) in ~20ms
     * 2. Google ML Kit Text Recognition -> reads amounts, times, English merchants, masks with exact coordinates
     * 3. Bundled Native C++ Tesseract 5 (tha+eng) -> reads Thai names, Thai dates, memos 100% offline
     */
    @PluginMethod
    public void scanSlipNative(PluginCall call) {
        String mediaIdStr = call.getString("mediaId");
        String inputBase64 = call.getString("base64");
        boolean runThaiOcr = call.getBoolean("runThaiOcr", true);
        boolean includeFullImage = call.getBoolean("includeFullImage", false);

        if ((mediaIdStr == null || mediaIdStr.isEmpty()) && (inputBase64 == null || inputBase64.isEmpty())) {
            call.reject("Missing mediaId or base64");
            return;
        }

        executor.execute(() -> {
            Bitmap bitmap = null;
            Bitmap preprocessed = null;
            try {
                if (mediaIdStr != null && !mediaIdStr.isEmpty()) {
                    bitmap = loadBitmapFromMediaId(Long.parseLong(mediaIdStr), 1600);
                } else {
                    byte[] raw = Base64.decode(inputBase64, Base64.DEFAULT);
                    bitmap = decodeScaledBytes(raw, 1600);
                }

                if (bitmap == null) {
                    call.reject("ไม่สามารถเปิดไฟล์รูปสลิปได้");
                    return;
                }

                InputImage inputImage = InputImage.fromBitmap(bitmap, 0);

                // Layer 1: ML Kit Barcode (Thai Bank Mini-QR)
                String qrRaw = "";
                try {
                    List<Barcode> barcodes = Tasks.await(getBarcodeScanner().process(inputImage));
                    for (Barcode bc : barcodes) {
                        String val = bc.getRawValue();
                        if (val != null && !val.isEmpty()) {
                            qrRaw = val;
                            // Prefer BOT slip QR starting with 0041 or 00
                            if (val.startsWith("0041") || val.startsWith("004")) {
                                break;
                            }
                        }
                    }
                } catch (Exception e) {
                    Log.w(TAG, "ML Kit barcode scan error", e);
                }

                // Layer 2: ML Kit Text Recognition (Numbers, Amounts, English Merchants, Masks, Coordinates)
                StringBuilder mlkitTextSb = new StringBuilder();
                JSArray mlkitLinesArr = new JSArray();
                try {
                    Text visionText = Tasks.await(getTextRecognizer().process(inputImage));
                    List<Text.Line> allLines = new ArrayList<>();
                    for (Text.TextBlock block : visionText.getTextBlocks()) {
                        allLines.addAll(block.getLines());
                    }
                    // Sort lines visually top-to-bottom, then left-to-right
                    Collections.sort(allLines, new Comparator<Text.Line>() {
                        @Override
                        public int compare(Text.Line a, Text.Line b) {
                            Rect ra = a.getBoundingBox();
                            Rect rb = b.getBoundingBox();
                            int ta = ra != null ? ra.top : 0;
                            int tb = rb != null ? rb.top : 0;
                            if (Math.abs(ta - tb) > 18) return Integer.compare(ta, tb);
                            int la = ra != null ? ra.left : 0;
                            int lb = rb != null ? rb.left : 0;
                            return Integer.compare(la, lb);
                        }
                    });

                    for (Text.Line line : allLines) {
                        String txt = line.getText();
                        if (txt == null || txt.trim().isEmpty()) continue;
                        mlkitTextSb.append(txt.trim()).append("\n");
                        Rect box = line.getBoundingBox();
                        JSObject lineObj = new JSObject();
                        lineObj.put("text", txt.trim());
                        if (box != null) {
                            lineObj.put("top", box.top);
                            lineObj.put("left", box.left);
                            lineObj.put("width", box.width());
                            lineObj.put("height", box.height());
                        }
                        mlkitLinesArr.put(lineObj);
                    }
                } catch (Exception e) {
                    Log.w(TAG, "ML Kit text scan error", e);
                }

                // Layer 3: Native Bundled Thai+Eng Tesseract 5 (only when requested)
                String thaiOcrText = "";
                if (runThaiOcr) {
                    try {
                        TessBaseAPI tess = getThaiTesseract();
                        if (tess != null) {
                            preprocessed = preprocessBitmapForThaiOcr(bitmap);
                            tess.setImage(preprocessed);
                            String rawThai = tess.getUTF8Text();
                            tess.clear();
                            if (rawThai != null) {
                                thaiOcrText = rawThai.trim();
                            }
                        }
                    } catch (Exception e) {
                        Log.w(TAG, "Native Thai Tesseract error", e);
                    }
                }

                // Compact preview for UI & IndexedDB storage (max 900px)
                String previewDataUrl = "data:image/jpeg;base64," + encodeBitmapJpegBase64(bitmap, 900, 78);

                JSObject ret = new JSObject();
                ret.put("qrRaw", qrRaw);
                ret.put("mlkitText", mlkitTextSb.toString().trim());
                ret.put("mlkitLines", mlkitLinesArr);
                ret.put("thaiOcrText", thaiOcrText);
                ret.put("previewDataUrl", previewDataUrl);
                ret.put("imageWidth", bitmap.getWidth());
                ret.put("imageHeight", bitmap.getHeight());
                if (includeFullImage) {
                    ret.put("imageBase64", encodeBitmapJpegBase64(bitmap, 1600, 86));
                }
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("สแกนสลิปไม่สำเร็จ: " + e.getMessage(), e);
            } finally {
                if (preprocessed != null && preprocessed != bitmap) {
                    preprocessed.recycle();
                }
                if (bitmap != null) {
                    bitmap.recycle();
                }
            }
        });
    }

    @PluginMethod
    public void readImageBase64(PluginCall call) {
        String mediaIdStr = call.getString("mediaId");
        if (mediaIdStr == null || mediaIdStr.isEmpty()) {
            call.reject("Missing mediaId");
            return;
        }
        int maxDim = Math.min(Math.max(call.getInt("maxDimension", 1600), 400), 2400);

        executor.execute(() -> {
            Bitmap bitmap = null;
            try {
                bitmap = loadBitmapFromMediaId(Long.parseLong(mediaIdStr), maxDim);
                if (bitmap == null) {
                    call.reject("ไม่สามารถเปิดไฟล์รูปภาพได้");
                    return;
                }
                String base64 = encodeBitmapJpegBase64(bitmap, maxDim, 86);
                JSObject ret = new JSObject();
                ret.put("base64", base64);
                ret.put("mimeType", "image/jpeg");
                ret.put("displayName", "slip_" + mediaIdStr + ".jpg");
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("อ่านไฟล์รูปสลิปไม่สำเร็จ: " + e.getMessage(), e);
            } finally {
                if (bitmap != null) bitmap.recycle();
            }
        });
    }

    /**
     * Gentle grayscale contrast normalization tuned for Thai mobile banking slips
     * (suppresses pastel/scenic watermarks while keeping dark Thai vowels and tone marks crisp).
     */
    private Bitmap preprocessBitmapForThaiOcr(Bitmap src) {
        int targetMax = 1400;
        float scale = Math.min(1f, (float) targetMax / Math.max(src.getWidth(), src.getHeight()));
        Bitmap working = scale < 0.99f
            ? Bitmap.createScaledBitmap(src, Math.max(1, Math.round(src.getWidth() * scale)), Math.max(1, Math.round(src.getHeight() * scale)), true)
            : src.copy(Bitmap.Config.ARGB_8888, true);

        int w = working.getWidth();
        int h = working.getHeight();
        int[] pixels = new int[w * h];
        working.getPixels(pixels, 0, w, 0, 0, w, h);

        for (int i = 0; i < pixels.length; i++) {
            int p = pixels[i];
            int r = Color.red(p);
            int g = Color.green(p);
            int b = Color.blue(p);
            int lum = (int) (0.299f * r + 0.587f * g + 0.114f * b);
            // Soft stretch: brighten light pastel backgrounds (> 195 -> white) without breaking thin Thai text
            int adj = Math.max(0, Math.min(255, (int) ((lum - 128) * 1.35f + 138)));
            if (adj > 205) adj = 255;
            pixels[i] = Color.rgb(adj, adj, adj);
        }

        Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        out.setPixels(pixels, 0, w, 0, 0, w, h);
        if (working != src) {
            working.recycle();
        }
        return out;
    }

    private Bitmap loadBitmapFromMediaId(long mediaId, int maxDim) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        Uri uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, mediaId);

        BitmapFactory.Options boundsOpts = new BitmapFactory.Options();
        boundsOpts.inJustDecodeBounds = true;
        try (InputStream is = resolver.openInputStream(uri)) {
            if (is == null) return null;
            BitmapFactory.decodeStream(is, null, boundsOpts);
        }

        int inSampleSize = 1;
        int maxOrig = Math.max(boundsOpts.outWidth, boundsOpts.outHeight);
        while (maxOrig / inSampleSize > maxDim * 2) {
            inSampleSize *= 2;
        }

        int rotationDegrees = 0;
        try (InputStream exifStream = resolver.openInputStream(uri)) {
            if (exifStream != null) {
                ExifInterface exif = new ExifInterface(exifStream);
                int orient = exif.getAttributeInt(
                    ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL
                );
                if (orient == ExifInterface.ORIENTATION_ROTATE_90) rotationDegrees = 90;
                else if (orient == ExifInterface.ORIENTATION_ROTATE_180) rotationDegrees = 180;
                else if (orient == ExifInterface.ORIENTATION_ROTATE_270) rotationDegrees = 270;
            }
        } catch (Exception ignored) {
        }

        BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
        decodeOpts.inSampleSize = inSampleSize;
        Bitmap bitmap;
        try (InputStream is = resolver.openInputStream(uri)) {
            if (is == null) return null;
            bitmap = BitmapFactory.decodeStream(is, null, decodeOpts);
        }
        if (bitmap == null) return null;

        int bw = bitmap.getWidth();
        int bh = bitmap.getHeight();
        float scale = Math.min(1f, (float) maxDim / Math.max(bw, bh));
        if (rotationDegrees != 0 || scale < 0.99f) {
            Matrix matrix = new Matrix();
            if (rotationDegrees != 0) matrix.postRotate(rotationDegrees);
            if (scale < 0.99f) matrix.postScale(scale, scale);
            Bitmap transformed = Bitmap.createBitmap(bitmap, 0, 0, bw, bh, matrix, true);
            if (transformed != bitmap) {
                bitmap.recycle();
                bitmap = transformed;
            }
        }
        return bitmap;
    }

    private Bitmap decodeScaledBytes(byte[] raw, int maxDim) {
        BitmapFactory.Options boundsOpts = new BitmapFactory.Options();
        boundsOpts.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(raw, 0, raw.length, boundsOpts);

        int inSampleSize = 1;
        int maxOrig = Math.max(boundsOpts.outWidth, boundsOpts.outHeight);
        while (maxOrig / inSampleSize > maxDim * 2) {
            inSampleSize *= 2;
        }

        int rotationDegrees = 0;
        try (ByteArrayInputStream exifIs = new ByteArrayInputStream(raw)) {
            ExifInterface exif = new ExifInterface(exifIs);
            int orient = exif.getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            );
            if (orient == ExifInterface.ORIENTATION_ROTATE_90) rotationDegrees = 90;
            else if (orient == ExifInterface.ORIENTATION_ROTATE_180) rotationDegrees = 180;
            else if (orient == ExifInterface.ORIENTATION_ROTATE_270) rotationDegrees = 270;
        } catch (Exception ignored) {
        }

        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = inSampleSize;
        Bitmap bitmap = BitmapFactory.decodeByteArray(raw, 0, raw.length, opts);
        if (bitmap == null) return null;

        int bw = bitmap.getWidth();
        int bh = bitmap.getHeight();
        float scale = Math.min(1f, (float) maxDim / Math.max(bw, bh));
        if (rotationDegrees != 0 || scale < 0.99f) {
            Matrix matrix = new Matrix();
            if (rotationDegrees != 0) matrix.postRotate(rotationDegrees);
            if (scale < 0.99f) matrix.postScale(scale, scale);
            Bitmap transformed = Bitmap.createBitmap(bitmap, 0, 0, bw, bh, matrix, true);
            if (transformed != bitmap) {
                bitmap.recycle();
                bitmap = transformed;
            }
        }
        return bitmap;
    }

    private String encodeBitmapJpegBase64(Bitmap src, int maxDim, int quality) {
        Bitmap target = src;
        boolean created = false;
        float scale = Math.min(1f, (float) maxDim / Math.max(src.getWidth(), src.getHeight()));
        if (scale < 0.99f) {
            target = Bitmap.createScaledBitmap(
                src,
                Math.max(1, Math.round(src.getWidth() * scale)),
                Math.max(1, Math.round(src.getHeight() * scale)),
                true
            );
            created = true;
        }
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        target.compress(Bitmap.CompressFormat.JPEG, quality, baos);
        if (created && target != src) {
            target.recycle();
        }
        return Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
    }

    private String loadThumbnailDataUrl(ContentResolver resolver, long mediaId) {
        try {
            Uri uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, mediaId);
            Bitmap thumb = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                thumb = resolver.loadThumbnail(uri, new Size(220, 220), null);
            } else {
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = 6;
                try (InputStream is = resolver.openInputStream(uri)) {
                    if (is != null) thumb = BitmapFactory.decodeStream(is, null, opts);
                }
            }
            if (thumb == null) return null;
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            thumb.compress(Bitmap.CompressFormat.JPEG, 72, baos);
            thumb.recycle();
            return "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        if (tessApi != null) {
            try {
                tessApi.recycle();
            } catch (Exception ignored) {
            }
            tessApi = null;
            tessInitialized = false;
        }
        if (barcodeScanner != null) {
            barcodeScanner.close();
            barcodeScanner = null;
        }
        if (textRecognizer != null) {
            textRecognizer.close();
            textRecognizer = null;
        }
        executor.shutdownNow();
    }
}
