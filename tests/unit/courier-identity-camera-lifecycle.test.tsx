import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/delivery/actions", () => ({
  submitIdentityVerificationAction: vi.fn(),
}));

vi.mock("@/i18n/client", () => ({
  useT: () => (key: string) => key,
}));

import { IdentityCapture } from "@/components/courier/identity-capture";

const SLOT_FIELDS = ["front", "back", "selfie"] as const;

class FakeTrack {
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

class FakeStream {
  tracks = [new FakeTrack(), new FakeTrack()];
  getTracks() {
    return this.tracks;
  }
}

class FakeDataTransfer {
  files: File[] = [];
  items = {
    add: (file: File) => {
      this.files.push(file);
    },
  };
}

type FakeMediaDevices = { getUserMedia: ReturnType<typeof vi.fn> };

// Every grant hands back a new stream, so a test can tell "the device the
// courier is looking at now" apart from "the one they replaced".
const granted: FakeStream[] = [];

function setMediaDevices(value: FakeMediaDevices | undefined) {
  // Navigator exposes mediaDevices through a getter, so the only way to give
  // the component a camera is to redefine the property on the instance.
  Object.defineProperty(navigator, "mediaDevices", { value, configurable: true });
}

function getUserMediaMock(): ReturnType<typeof vi.fn> {
  // The test double replaces the whole MediaDevices interface, so it is not
  // shape-compatible with the DOM type the compiler still sees here.
  const devices = navigator.mediaDevices as unknown as FakeMediaDevices | undefined;
  if (!devices) throw new Error("no camera was installed on the fake navigator");
  return devices.getUserMedia;
}

function cameraStream(index = 0): FakeStream {
  const stream = granted[index];
  if (!stream) throw new Error(`no camera was granted on call ${index}`);
  return stream;
}

function stoppedTracks(stream: FakeStream): number {
  return stream.tracks.filter((track) => track.stopped).length;
}

function installCamera() {
  setMediaDevices({
    getUserMedia: vi.fn().mockImplementation(async () => {
      const stream = new FakeStream();
      granted.push(stream);
      return stream;
    }),
  });
}

function clickTakePhoto() {
  fireEvent.click(screen.getByRole("button", { name: "delivery.identity.takePhoto" }));
}

function slotInput(field: string): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>(`input[type="file"][name="${field}"]`);
  if (!input) throw new Error(`missing file input for slot "${field}"`);
  return input;
}

function videoElement(): HTMLVideoElement {
  const video = document.querySelector("video");
  if (!video) throw new Error("the selfie preview element is not mounted");
  return video;
}

function panelVisible(): boolean {
  const panel = videoElement().parentElement;
  if (!panel) throw new Error("the preview panel has no container");
  return !panel.className.includes("hidden");
}

/** The frame path writes through DataTransfer, which jsdom only partly models. */
function makeInputAcceptFiles(input: HTMLInputElement) {
  Object.defineProperty(input, "files", { value: [], writable: true, configurable: true });
  return input;
}

function giveVideoIntrinsicSize() {
  Object.defineProperty(videoElement(), "videoWidth", { value: 480, configurable: true });
  Object.defineProperty(videoElement(), "videoHeight", { value: 640, configurable: true });
}

async function openCamera(): Promise<FakeStream> {
  installCamera();
  clickTakePhoto();
  await waitFor(() => expect(panelVisible()).toBe(true));
  return cameraStream(granted.length - 1);
}

describe("identity capture camera lifecycle", () => {
  beforeEach(() => {
    granted.length = 0;
    vi.stubGlobal("DataTransfer", FakeDataTransfer);

    // jsdom has no camera, no canvas raster and no object URLs, so each is
    // replaced with the smallest stand-in that keeps the real code paths running.
    setMediaDevices(undefined);
    Object.defineProperty(HTMLVideoElement.prototype, "play", {
      value: () => Promise.resolve(),
      configurable: true,
    });
    Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", {
      value(cb: (blob: Blob | null) => void) {
        cb(new Blob(["frame"], { type: "image/jpeg" }));
      },
      configurable: true,
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:local-preview");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("never touches the camera until the courier asks for it", () => {
    render(<IdentityCapture intro="capture your documents" />);

    expect(navigator.mediaDevices).toBeUndefined();
    expect(panelVisible()).toBe(false);
    expect(screen.getByRole("button", { name: "delivery.identity.submit" })).toBeDisabled();
  });

  it("shows a live preview bound to the stream the courier just granted", async () => {
    render(<IdentityCapture intro="capture your documents" />);
    const stream = await openCamera();

    const getUserMedia = getUserMediaMock();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia.mock.calls[0]?.[0]).toEqual({
      video: { facingMode: { ideal: "user" } },
      audio: false,
    });
    expect(stoppedTracks(stream)).toBe(0);
  });

  it("freezes a frame into the selfie input and releases the device", async () => {
    render(<IdentityCapture intro="capture your documents" />);
    const stream = await openCamera();
    giveVideoIntrinsicSize();
    const input = makeInputAcceptFiles(slotInput("selfie"));

    fireEvent.click(screen.getByRole("button", { name: "delivery.identity.capture" }));
    await waitFor(() => expect(panelVisible()).toBe(false));

    expect(stoppedTracks(stream)).toBe(stream.tracks.length);
    const captured = (input as unknown as { files: File[] }).files[0];
    expect(captured?.name).toBe("selfie.jpg");
    expect(captured?.type).toBe("image/jpeg");
  });

  it("releases the first device when the courier retakes the selfie", async () => {
    render(<IdentityCapture intro="capture your documents" />);
    const first = await openCamera();
    giveVideoIntrinsicSize();
    makeInputAcceptFiles(slotInput("selfie"));

    fireEvent.click(screen.getByRole("button", { name: "delivery.identity.capture" }));
    await waitFor(() => expect(panelVisible()).toBe(false));

    fireEvent.click(screen.getByRole("button", { name: "delivery.identity.retake" }));
    await waitFor(() => expect(panelVisible()).toBe(true));

    expect(getUserMediaMock()).toHaveBeenCalledTimes(2);
    expect(stoppedTracks(first)).toBe(first.tracks.length);
    expect(stoppedTracks(cameraStream(1))).toBe(0);
  });

  it("stops the device when the courier cancels the preview", async () => {
    render(<IdentityCapture intro="capture your documents" />);
    const stream = await openCamera();

    fireEvent.click(screen.getByRole("button", { name: "delivery.identity.cancel" }));
    await waitFor(() => expect(panelVisible()).toBe(false));

    expect(stoppedTracks(stream)).toBe(stream.tracks.length);
  });

  it("stops the device when the courier leaves the page mid-preview", async () => {
    const { unmount } = render(<IdentityCapture intro="capture your documents" />);
    const stream = await openCamera();

    unmount();
    expect(stoppedTracks(stream)).toBe(stream.tracks.length);
  });

  it("offers the file upload path when the courier denies camera access", async () => {
    render(<IdentityCapture intro="capture your documents" />);
    setMediaDevices({
      getUserMedia: vi
        .fn()
        .mockRejectedValue(new DOMException("Permission denied", "NotAllowedError")),
    });

    clickTakePhoto();
    await waitFor(() =>
      expect(screen.getByText("delivery.identity.cameraErrors.permissionDenied")).toBeTruthy(),
    );

    const input = slotInput("selfie");
    const click = vi.spyOn(input, "click").mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole("button", { name: "delivery.identity.uploadFallback" }));

    expect(click).toHaveBeenCalledTimes(1);
    expect(panelVisible()).toBe(false);
  });

  it("explains an absent camera without hiding the upload path", async () => {
    render(<IdentityCapture intro="capture your documents" />);
    setMediaDevices({
      getUserMedia: vi.fn().mockRejectedValue(new DOMException("No camera", "NotFoundError")),
    });

    clickTakePhoto();
    await waitFor(() =>
      expect(screen.getByText("delivery.identity.cameraErrors.unavailable")).toBeTruthy(),
    );

    expect(screen.getByRole("button", { name: "delivery.identity.uploadFallback" })).toBeEnabled();
  });

  it("falls back to the same message when the browser has no camera API", async () => {
    render(<IdentityCapture intro="capture your documents" />);
    setMediaDevices(undefined);

    clickTakePhoto();
    await waitFor(() =>
      expect(screen.getByText("delivery.identity.cameraErrors.unsupported")).toBeTruthy(),
    );

    expect(granted).toHaveLength(0);
  });

  it("keeps submitting through the hidden inputs once all three slots are filled", async () => {
    render(<IdentityCapture intro="capture your documents" />);

    for (const field of SLOT_FIELDS) {
      const input = slotInput(field);
      makeInputAcceptFiles(input);
      fireEvent.change(input, {
        target: { files: [new File(["bytes"], `${field}.png`, { type: "image/png" })] },
      });
    }

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "delivery.identity.submit" })).toBeEnabled(),
    );
    expect(navigator.mediaDevices).toBeUndefined();
  });
});
