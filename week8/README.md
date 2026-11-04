# Shared Mind — Week 8

Live version: [Shared Mind — Week 8](https://allenqhx-sudo.github.io/Shared-Mind/week8/)

## Project Idea

Shared Mind grew from my earlier **Thought Bubbles** idea. People can leave thoughts in a shared space and connect two thoughts to create a new idea.

Thoughts now appear as small black 3D Thought Goos with white eyes. Week 8 adds body gestures for moving through this space, while keeping the mouse for precise object selection.

## Week 8 Hand Controls

Click **Enable Hand Control** to start the webcam and ml5 HandPose.

- **One fist:** move it to rotate the space. Hold still to stop. Open your hand to release the view; the camera stays at its current angle.
- **Two fists:** move them together to rotate, and change their distance to zoom. These actions can happen together. Move the fists apart to zoom in and closer to zoom out. Open either fist to end two-fist control.
- **Mouse:** click a Thought Goo to see its avatar, display name and thought. Mouse orbiting, zooming, dragging and selection remain available.

The gesture states are `IDLE`, `ONE_FIST_ROTATE` and `TWO_FIST_TRANSFORM`. Open hands alone do not control the camera.

Hand-based Goo selection was explored during development and removed from the final Week 8 version. The final design uses body gestures for broad spatial navigation and mouse input for precise, reliable object selection. Pinching and pointing do not select thoughts, and there is no hand-selection cursor or dwell timer.

**Disable Hand Control** stops hand detection and webcam tracks, releases camera control and preserves the current view. Mouse selection remains available.

## The Shared Space

- Google and Email / Password sign-in use Firebase Authentication. Users can edit their display name and upload a small avatar.
- Firebase Realtime Database synchronizes public thoughts under `sharedThoughts/thoughts`. New thoughts include the signed-in user's `uid`.
- The space displays up to 10 Goos. Older thoughts remain in Firebase. A pending AI result uses one visible slot.
- Goos float slowly, collide softly and can be dragged. Public positions are saved when a manual drag ends; automatic movement stays local.
- Browser-local multilingual embeddings and cosine similarity support semantic relationships, thin connecting strands and spatial groups.
- **Navigation by Creation** uses a temporary draft embedding while typing. Related Goos can respond before the thought is submitted; the draft is not shared.

## Combining Thoughts

Select two Goos with the mouse and click **Generate**, or deliberately drag two together and release them. The [NYU / ITP / IMA Replicate proxy](https://itp-ima-replicate-proxy.web.app/api/create_n_get) combines their thoughts into a new idea.

The result first appears as a local pending Goo:

- **Add to Space** saves it to Firebase, including its creator's `uid` and the two source `parentIds`.
- **Delete** discards it locally.

The original thoughts remain. Other users cannot see the pending result before it is added to the shared space. Ordinary collisions and semantic attraction do not trigger AI.

## Camera Privacy

Camera processing stays on this device. The application does not record or upload webcam frames, landmarks or gesture data. The webcam starts only after **Enable Hand Control** is clicked.

HandPose and embedding model files download from their providers. Firebase and AI generation use network services for shared thoughts and generated text. Camera access requires localhost or HTTPS.

## How to Run This Archive

Open a terminal in the repository root, which contains the `week8` folder, and run:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open [http://localhost:8000/week8/](http://localhost:8000/week8/).

Keep the server running. Use a browser with WebGL and allow camera access if you want hand controls. An internet connection is needed for Firebase, AI and the initial library and model downloads.

This folder preserves the final Week 8 version. Hand tracking quality depends on the camera, lighting and hand visibility; mouse controls remain available.
