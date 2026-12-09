// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ProfileForm from "@/components/auth/ProfileForm";
import { PROFILE_ERROR_MESSAGES, profileErrorMessage } from "../profileMessages";

/**
 * Tier 1-B — ProfileForm error opacity (D1-5).
 *
 * The profile page was the last place raw Supabase error strings could
 * reach the UI. Both update paths (avatar upload, display name) must show
 * the fixed opaque message and NEVER the underlying error detail; the real
 * detail goes to console.error only.
 */

const SENTINEL = "SENTINEL_RAW_AUTH_DETAIL_7c2d";

const { uploadMock, updateUserMock, getPublicUrlMock } = vi.hoisted(() => ({
  uploadMock: vi.fn(),
  updateUserMock: vi.fn(),
  getPublicUrlMock: vi.fn(() => ({ data: { publicUrl: null } })),
}));

vi.mock("@ops-upgrade/auth-core", () => ({
  createBrowserClient: () => ({
    storage: {
      from: () => ({
        upload: uploadMock,
        getPublicUrl: getPublicUrlMock,
      }),
    },
    auth: { updateUser: updateUserMock },
  }),
}));

// The cropper is a heavy canvas UI; expose its completion callback instead.
vi.mock("@/components/common/ImageCropperModal", () => ({
  default: ({
    onCropComplete,
  }: {
    onCropComplete: (file: File | null) => void;
  }) => (
    <button
      type="button"
      data-testid="cropper-complete"
      onClick={() =>
        onCropComplete(new File(["x"], "avatar.jpg", { type: "image/jpeg" }))
      }
    >
      complete-crop
    </button>
  ),
}));

function renderForm() {
  return render(
    <ProfileForm
      userId="user-1"
      currentName="Ada"
      currentAvatarUrl={null}
      onProfileUpdated={() => {}}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom has no object-URL implementation; the component revokes blob URLs.
  URL.createObjectURL = vi.fn(() => "blob:fake");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(console, "error").mockImplementation(() => {});
  updateUserMock.mockResolvedValue({ error: null });
  getPublicUrlMock.mockReturnValue({ data: { publicUrl: null } });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("error opacity — no raw supabase detail reaches the UI", () => {
  it("shows the fixed message when the avatar upload fails", async () => {
    uploadMock.mockResolvedValue({ error: { message: SENTINEL } });
    renderForm();

    // Select a valid image → cropper opens (mocked) → complete the crop.
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(["x"], "avatar.jpg", { type: "image/jpeg" })] },
    });
    fireEvent.click(await screen.findByTestId("cropper-complete"));

    await waitFor(() =>
      expect(screen.getByText(PROFILE_ERROR_MESSAGES.avatar)).toBeTruthy()
    );
    expect(screen.queryByText(SENTINEL)).toBeNull();
    // The real detail is logged, never rendered.
    expect(console.error).toHaveBeenCalled();
  });

  it("shows the fixed message when the avatar metadata update fails", async () => {
    uploadMock.mockResolvedValue({ error: null });
    updateUserMock.mockResolvedValue({ error: { message: SENTINEL } });
    renderForm();

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(["x"], "avatar.jpg", { type: "image/jpeg" })] },
    });
    fireEvent.click(await screen.findByTestId("cropper-complete"));

    await waitFor(() =>
      expect(screen.getByText(PROFILE_ERROR_MESSAGES.avatar)).toBeTruthy()
    );
    expect(screen.queryByText(SENTINEL)).toBeNull();
  });

  it("shows the fixed message when the name update fails", async () => {
    updateUserMock.mockResolvedValue({ error: { message: SENTINEL } });
    renderForm();

    fireEvent.change(screen.getByPlaceholderText("Enter your name"), {
      target: { value: "New Name" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Name" }));

    await waitFor(() =>
      expect(screen.getByText(PROFILE_ERROR_MESSAGES.name)).toBeTruthy()
    );
    expect(screen.queryByText(SENTINEL)).toBeNull();
  });
});

describe("profileErrorMessage", () => {
  it("maps each profile operation to its fixed string", () => {
    expect(profileErrorMessage("avatar")).toBe(
      "Avatar upload failed. Please try again."
    );
    expect(profileErrorMessage("name")).toBe(
      "Failed to update name. Please try again."
    );
  });
});
