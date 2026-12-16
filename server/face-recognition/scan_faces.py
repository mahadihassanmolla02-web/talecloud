"""CPU-based local face detection and embeddings for TaleCloud.
First run downloads InsightFace buffalo_l model weights to the current user's cache.
"""
import json
import os
import sys
import contextlib


def main():
    if len(sys.argv) != 2:
        raise SystemExit('Usage: scan_faces.py <input-json>')
    try:
        import cv2
        from insightface.app import FaceAnalysis
    except Exception as exc:
        raise SystemExit('Install server/face-recognition/requirements.txt first. ' + str(exc))

    with open(sys.argv[1], 'r', encoding='utf-8') as handle:
        items = json.load(handle)

    with contextlib.redirect_stdout(sys.stderr):
        app = FaceAnalysis(name='buffalo_l', providers=['CPUExecutionProvider'])
        app.prepare(ctx_id=-1, det_size=(640, 640))
    faces_out = []
    scanned = 0
    for item in items:
        image_path = item.get('path')
        image = cv2.imread(image_path) if image_path and os.path.isfile(image_path) else None
        if image is None:
            continue
        scanned += 1
        try:
            with contextlib.redirect_stdout(sys.stderr):
                faces = app.get(image)
        except Exception:
            continue
        for face in faces:
            embedding = getattr(face, 'normed_embedding', None)
            if embedding is None:
                continue
            faces_out.append({
                'fileId': item['id'],
                'embedding': [float(x) for x in embedding.tolist()],
            })
    print(json.dumps({'scanned': scanned, 'faces': faces_out}, separators=(',', ':')))


if __name__ == '__main__':
    main()
