"""Fill the devcontainer's Stash with a sample library. Called by "dev start" and "dev reset".

All media is made here with ffmpeg (test patterns, tones), so nothing is downloaded and nothing is real content.
"""
import json
import os
import subprocess
import sys
import time
import urllib.request

URL = os.environ["STASH_URL"] + "/graphql"
DATA = os.environ["STASH_DEV_DATA"]
WORKSPACE = os.environ["WORKSPACE"]
MEDIA = os.path.join(DATA, "media")

H264 = ["-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart"]
HEVC = ["-c:v", "libx265", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "ac3", "-x265-params", "log-level=error"]
MPEG4 = ["-c:v", "mpeg4", "-q:v", "5", "-c:a", "libmp3lame"]

# "Test pattern" and "Needs transcode HEVC" show the same: a pair for the Duplicates page.
# file name, picture (an ffmpeg source), size, codecs
VIDEOS = [
    ("Color bars.mp4", "smptehdbars", "1920x1080", H264),
    ("Test pattern.mp4", "testsrc2", "1280x720", H264),
    ("Fractal zoom.mp4", "mandelbrot", "1280x720", H264),
    ("Game of life.mp4", "life=mold=10:ratio=0.1:death_color=#C83232:life_color=#00ff00", "640x360", H264),
    ("Gradients.mp4", "gradients=speed=0.05:seed=1", "1280x720", H264),
    ("Warm gradients.mp4", "gradients=c0=orange:c1=red:c2=purple:n=3:speed=0.03:seed=2", "1920x1080", H264),
    ("Cool gradients.mp4", "gradients=c0=navy:c1=teal:c2=white:n=3:speed=0.04:seed=3", "1280x720", H264),
    ("Portrait gradients.mp4", "gradients=c0=magenta:c1=blue:speed=0.05:seed=4", "720x1280", H264),
    ("Needs transcode HEVC.mkv", "testsrc2", "1280x720", HEVC),
    ("Needs transcode MPEG-4.avi", "gradients=c0=green:c1=yellow:speed=0.05:seed=5", "640x480", MPEG4),
]
SECONDS = 20
IMAGES = 20


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def make_media():
    videos, images = os.path.join(MEDIA, "Videos"), os.path.join(MEDIA, "Pictures")
    os.makedirs(videos, exist_ok=True)
    os.makedirs(images, exist_ok=True)
    # a short click twice a second (120 BPM), so that beat detection has something to find
    clicks = "aevalsrc='0.8*sin(2*PI*880*t)*exp(-40*mod(t,0.5))':s=44100"
    for name, picture, size, codecs in VIDEOS:
        source = f"{picture}{':' if '=' in picture else '='}size={size}:rate=30"
        ffmpeg("-f", "lavfi", "-i", source, "-f", "lavfi", "-i", clicks, "-t", str(SECONDS), *codecs, os.path.join(videos, name))
    for n in range(1, IMAGES + 1):
        size = "900x1200" if n % 3 == 0 else "1200x800"
        ffmpeg("-f", "lavfi", "-i", f"gradients=size={size}:n=4:seed={n}:rate=1", "-frames:v", "1", os.path.join(images, f"Picture {n:02}.jpg"))


def gql(query, **variables):
    body = json.dumps({"query": query, "variables": variables}).encode()
    req = urllib.request.Request(URL, body, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        answer = json.load(r)
    if answer.get("errors"):
        sys.exit("Stash answered with an error: " + "; ".join(e["message"] for e in answer["errors"]))
    return answer["data"]


def create(kind, **fields):
    name = f"{kind[0].lower()}{kind[1:]}Create"
    return gql(f"mutation($i: {kind}CreateInput!) {{ {name}(input: $i) {{ id }} }}", i=fields)[name]["id"]


def wait_for(job):
    while True:
        j = gql("query($i: FindJobInput!) { findJob(input: $i) { status error } }", i={"id": job})["findJob"]
        if not j or j["status"] == "FINISHED":
            return
        if j["status"] in ("FAILED", "CANCELLED"):
            sys.exit(f"Stash job {j['status'].lower()}: {j.get('error')}")
        time.sleep(0.5)


def set_up_stash():
    if gql("{ systemStatus { status } }")["systemStatus"]["status"] == "SETUP":
        gql("mutation($i: SetupInput!) { setup(input: $i) }", i={
            "configLocation": os.path.join(DATA, "config.yml"),
            "stashes": [{"path": MEDIA, "excludeVideo": False, "excludeImage": False}],
            "databaseFile": os.path.join(DATA, "stash.sqlite"),
            "generatedLocation": os.path.join(DATA, "generated"),
            "cacheLocation": os.path.join(DATA, "cache"),
            "blobsLocation": os.path.join(DATA, "blobs"),
            "storeBlobsInDatabase": False,
        })
    # Stash uses the plugins straight from the repo: edits show after reloading the page
    gql("mutation($i: ConfigGeneralInput!) { configureGeneral(input: $i) { pluginsPath } }",
        i={"pluginsPath": os.path.join(WORKSPACE, "plugins"),
           "createGalleriesFromFolders": False,
           "parallelTasks": 0, "previewPreset": "ultrafast"})  # 0 = as many as the computer can take
    gql("mutation($p: Map) { configureUI(partial: $p) }", p={"lastNoteSeen": 99991231})  # no release notes window
    gql("mutation { reloadPlugins }")


def add_details():
    performers = [create("Performer", name=f"Performer {n:02}", favorite=n == 1) for n in range(1, 5)]
    studios = [create("Studio", name=f"Studio {x}") for x in "AB"]
    tags = [create("Tag", name=name) for name in ("Colorful", "Pattern", "Slow", "Fast", "Highlight")]

    scenes = gql("{ findScenes(filter: {per_page: -1, sort: \"path\"}) { scenes { id } } }")["findScenes"]["scenes"]
    for n, scene in enumerate(scenes):
        gql("mutation($i: SceneUpdateInput!) { sceneUpdate(input: $i) { id } }", i={
            "id": scene["id"],
            "details": "Sample scene made for development.",
            "date": f"2024-{n % 12 + 1:02}-15",
            "rating100": 40 + n * 5,
            "studio_id": studios[n % 2],
            "performer_ids": [performers[n % 4], performers[(n + 1) % 4]],
            "tag_ids": [tags[n % 4]],
        })
        if n % 2 == 0:
            gql("mutation($id: ID!) { sceneAddPlay(id: $id) { count } sceneAddO(id: $id) { count } }", id=scene["id"])
        if n % 3 == 0:
            create("SceneMarker", scene_id=scene["id"], title="Highlight", seconds=5, primary_tag_id=tags[4], tag_ids=[])

    images = gql("{ findImages(filter: {per_page: -1, sort: \"path\"}) { images { id } } }")["findImages"]["images"]
    gallery = create("Gallery", title="Sample gallery", performer_ids=performers[:2], tag_ids=tags[:1])
    gql("mutation($i: GalleryAddInput!) { addGalleryImages(input: $i) }",
        i={"gallery_id": gallery, "image_ids": [i["id"] for i in images[:12]]})


def main():
    if "--reload" in sys.argv:
        gql("mutation { reloadPlugins }")
        return
    print("Making the sample library (once, takes a few minutes) …", flush=True)
    make_media()
    set_up_stash()
    wait_for(gql("mutation { metadataScan(input: {scanGenerateCovers: true, scanGenerateThumbnails: true}) }")["metadataScan"])
    add_details()
    wait_for(gql("mutation { metadataGenerate(input: {previews: true, sprites: true, phashes: true, markers: true}) }")["metadataGenerate"])


if __name__ == "__main__":
    main()
