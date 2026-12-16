"""For each GLB: raw size, bytes in images vs the rest, and the images re-encoded as WebP (q85, 1K cap) as gltf-transform's
--texture-compress webp --texture-size 1024 would. Usage: python3 -I sizes.py <glb>..."""
import io, json, struct, sys
from PIL import Image
for path in sys.argv[1:]:
    data = open(path, "rb").read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    gj = json.loads(data[20:20 + jlen])
    bin_off = 20 + jlen + 8
    img_bytes, webp = 0, 0
    for im in gj.get("images", []):
        bv = gj["bufferViews"][im["bufferView"]]
        raw = data[bin_off + bv.get("byteOffset", 0): bin_off + bv.get("byteOffset", 0) + bv["byteLength"]]
        img_bytes += len(raw)
        pil = Image.open(io.BytesIO(raw))
        pil.thumbnail((1024, 1024))
        out = io.BytesIO()
        pil.save(out, "WEBP", quality=85)
        webp += out.tell()
    rest = len(data) - img_bytes
    print(f"{path.split('/')[-1]:24s} raw {len(data)/1e3:8.0f} kB  images {img_bytes/1e3:7.0f} kB  other {rest/1e3:6.0f} kB  -> webp images {webp/1e3:6.0f} kB, total ~{(rest+webp)/1e3:6.0f} kB")
