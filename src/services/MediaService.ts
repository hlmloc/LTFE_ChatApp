
export interface UploadedImage {
    url: string;
    name: string;
    mimeType: string;
    size: number;
}

export interface UploadedVoice {
    url: string;
    name: string;
    mimeType: string;
    size: number;
}
export interface UploadedFile {
    url: string;
    name: string;
    mimeType: string;
    size: number;
}
export interface UploadedVideo {
    url: string;
    name: string;
    mimeType: string;
    size: number;
    duration?: number;
}
const CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
const UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
const VOICE_UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_VOICE_UPLOAD_PRESET;
const FILE_UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_FILE_UPLOAD_PRESET;
const VIDEO_UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_VIDEO_UPLOAD_PRESET;

export async function uploadImage(file: File): Promise<UploadedImage> {
    if (!CLOUD_NAME || !UPLOAD_PRESET) {
        throw new Error("Chưa cấu hình Cloudinary");
    }

    if (!file.type.startsWith("image/")) {
        throw new Error("File được chọn không phải hình ảnh");
    }

    const MAX_SIZE = 5 * 1024 * 1024;

    if (file.size > MAX_SIZE) {
        throw new Error("Hình ảnh không được vượt quá 5 MB");
    }

    const formData = new FormData();

    formData.append("file", file);
    formData.append("upload_preset", UPLOAD_PRESET);
    formData.append("folder", "echochat/images");

    const response = await fetch(
        `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`,
        {
            method: "POST",
            body: formData,
        }
    );

    const data = await response.json();

    if (!response.ok) {
        throw new Error(
            data.error?.message || "Upload hình ảnh thất bại"
        );
    }

    if (!data.secure_url) {
        throw new Error("Cloudinary không trả về URL hình ảnh");
    }

    return {
        url: data.secure_url,
        name: file.name,
        mimeType: file.type,
        size: file.size,
    };
}
export async function uploadVoice(file: File): Promise<UploadedVoice> {
    if (!CLOUD_NAME || !VOICE_UPLOAD_PRESET) {
        throw new Error("Chưa cấu hình Cloudinary cho voice");
    }

    if (!file.type.startsWith("audio/")) {
        throw new Error("File được chọn không phải file âm thanh");
    }

    const MAX_SIZE = 10 * 1024 * 1024;

    if (file.size > MAX_SIZE) {
        throw new Error("File ghi âm không được vượt quá 10 MB");
    }

    const formData = new FormData();

    formData.append("file", file);
    formData.append("upload_preset", VOICE_UPLOAD_PRESET);
    formData.append("folder", "echochat/voices");

    const response = await fetch(
        `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/video/upload`,
        {
            method: "POST",
            body: formData,
        }
    );

    const data = await response.json();

    if (!response.ok) {
        throw new Error(
            data.error?.message || "Upload voice thất bại"
        );
    }

    if (!data.secure_url) {
        throw new Error("Cloudinary không trả về URL voice");
    }

    return {
        url: data.secure_url,
        name: file.name,
        mimeType: file.type,
        size: file.size,
    };
}
export async function uploadFile(file: File): Promise<UploadedFile> {
    if (!CLOUD_NAME || !FILE_UPLOAD_PRESET) {
        throw new Error("Chưa cấu hình Cloudinary cho file");
    }

    const allowedExtensions = [
        "pdf",
        "doc",
        "docx",
        "xls",
        "xlsx",
        "ppt",
        "pptx",
        "txt",
        "csv",
        "zip",
        "rar",
        "7z",
    ];

    const extension = file.name.split(".").pop()?.toLowerCase();

    if (!extension || !allowedExtensions.includes(extension)) {
        throw new Error("Định dạng file không được hỗ trợ");
    }

    const MAX_SIZE = 10 * 1024 * 1024;

    if (file.size === 0) {
        throw new Error("File không được để trống");
    }

    if (file.size > MAX_SIZE) {
        throw new Error("File không được vượt quá 10 MB");
    }

    const formData = new FormData();

    formData.append("file", file);
    formData.append("upload_preset", FILE_UPLOAD_PRESET);
    formData.append("folder", "echochat/files");

    const response = await fetch(
        `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/raw/upload`,
        {
            method: "POST",
            body: formData,
        }
    );

    const data = await response.json();

    if (!response.ok) {
        throw new Error(
            data.error?.message || "Upload file thất bại"
        );
    }

    if (!data.secure_url) {
        throw new Error("Cloudinary không trả về URL file");
    }

    return {
        url: data.secure_url,
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        size: file.size,
    };
}
export async function uploadVideo(file: File): Promise<UploadedVideo> {
    if (!CLOUD_NAME || !VIDEO_UPLOAD_PRESET) {
        throw new Error("Chưa cấu hình Cloudinary cho video");
    }

    const allowedExtensions = ["mp4", "webm", "mov", "ogg", "m4v"];
    const extension = file.name.split(".").pop()?.toLowerCase();

    if (
        !file.type.startsWith("video/") &&
        (!extension || !allowedExtensions.includes(extension))
    ) {
        throw new Error("File được chọn không phải video hợp lệ");
    }

    if (file.size === 0) {
        throw new Error("File video không được để trống");
    }

    const MAX_SIZE = 50 * 1024 * 1024; // 50 MB (Cloudinary gói Free hỗ trợ tối đa 100 MB)

    if (file.size > MAX_SIZE) {
        throw new Error("Video không được vượt quá 50 MB");
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", VIDEO_UPLOAD_PRESET);
    formData.append("folder", "echochat/videos");

    const response = await fetch(
        `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/video/upload`,
        {
            method: "POST",
            body: formData,
        }
    );

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error?.message || "Upload video thất bại");
    }

    if (!data.secure_url) {
        throw new Error("Cloudinary không trả về URL video");
    }

    return {
        url: data.secure_url,
        name: file.name,
        mimeType: file.type || "video/mp4",
        size: file.size,
        duration: typeof data.duration === "number" ? data.duration : undefined,
    };
}