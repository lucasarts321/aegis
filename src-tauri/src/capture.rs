//! Single-window read-only capture. No desktop fallback, game memory, injected
//! code, input or network service. Explicit live reviews save Dota-only frames.
use serde::Serialize;

#[derive(Serialize)]
struct Word {
    text: String,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}

#[derive(Serialize)]
struct Hud {
    width: u32,
    height: u32,
    rgba: String,
}

#[derive(Serialize)]
pub struct Scan {
    width: u32,
    height: u32,
    words: Vec<Word>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    prices: Vec<Word>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    titles: Vec<Word>,
    #[serde(skip_serializing_if = "Option::is_none")]
    hud: Option<Hud>,
    #[serde(skip_serializing_if = "Vec::is_empty", rename = "socketWords")]
    socket_words: Vec<Word>,
    #[serde(skip_serializing_if = "Vec::is_empty", rename = "componentWords")]
    component_words: Vec<Word>,
    /// A closer read of the price on each ingredient card, misreads included.
    #[serde(skip_serializing_if = "Vec::is_empty", rename = "cardPrices")]
    card_prices: Vec<Word>,
    /// A closer read of the effect lines on each shop card.
    #[serde(skip_serializing_if = "Vec::is_empty", rename = "cardWords")]
    card_words: Vec<Word>,
    /// Damage, attack speed, armor and magic resistance beside the hero portrait.
    #[serde(skip_serializing_if = "Vec::is_empty", rename = "statWords")]
    stat_words: Vec<Word>,
    /// The strip right of the inventory, where unused augments wait.
    #[serde(skip_serializing_if = "Option::is_none")]
    beside: Option<Hud>,
    preview: String,
    /// Names this frame for the training log. Absent for imported pictures.
    #[serde(skip_serializing_if = "Option::is_none")]
    captured: Option<u64>,
}

/// The full-size JPEG of one of the last live frames, for the training log.
pub fn still(captured: u64) -> Option<Vec<u8>> {
    #[cfg(windows)]
    return win::still(captured);
    #[cfg(not(windows))]
    return None;
}

const MAX_BYTES: usize = 24 * 1024 * 1024;
const NOT_FOCUSED: &str = "Waiting for Dota 2 in the foreground.";

#[tauri::command]
pub async fn scan_dota(review_session: Option<i64>) -> Result<Scan, String> {
    dispatch(None, review_session.unwrap_or_default()).await
}

fn photo_body(body: &tauri::ipc::InvokeBody) -> Result<&[u8], String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = body else {
        return Err("Pass the screenshot as raw PNG or JPEG bytes.".into());
    };
    if bytes.len() > MAX_BYTES {
        return Err("Choose a PNG or JPEG up to 24 MiB.".into());
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn scan_photo(request: tauri::ipc::Request<'_>) -> Result<Scan, String> {
    let bytes = photo_body(request.body())?;
    dispatch(Some(bytes.to_vec()), 0).await
}

async fn dispatch(bytes: Option<Vec<u8>>, review_session: i64) -> Result<Scan, String> {
    static GATE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = GATE
            .try_lock()
            .map_err(|_| "A scan is already in progress.")?;
        #[cfg(windows)]
        return win::read_session(bytes.as_deref(), review_session).map_err(|e| e.message());
        #[cfg(not(windows))]
        return Err("Window capture and OCR require Windows.".into());
    })
    .await
    .map_err(|_| "The scanner stopped unexpectedly.")?
}

#[cfg(windows)]
mod win {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use std::{sync::mpsc, time::Duration};
    use windows::{
        core::{factory, Error, IInspectable, Interface, Result, HSTRING},
        Foundation::TypedEventHandler,
        Globalization::Language,
        Graphics::{
            Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession},
            DirectX::{Direct3D11::IDirect3DDevice, DirectXPixelFormat},
            Imaging::{
                BitmapAlphaMode, BitmapBufferAccessMode, BitmapDecoder, BitmapEncoder,
                BitmapPixelFormat, BitmapTransform, ColorManagementMode, ExifOrientationMode,
                SoftwareBitmap,
            },
        },
        Media::Ocr::OcrEngine,
        Storage::Streams::{
            Buffer, DataReader, DataWriter, InMemoryRandomAccessStream, InputStreamOptions,
        },
        Win32::{
            Foundation::{CloseHandle, E_FAIL, HMODULE, HWND},
            Graphics::{
                Direct3D::D3D_DRIVER_TYPE_HARDWARE,
                Direct3D11::{
                    D3D11CreateDevice, ID3D11Device, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                    D3D11_SDK_VERSION,
                },
                Dxgi::IDXGIDevice,
            },
            System::{
                Diagnostics::ToolHelp::{
                    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                    TH32CS_SNAPPROCESS,
                },
                WinRT::{
                    Direct3D11::CreateDirect3D11DeviceFromDXGIDevice,
                    Graphics::Capture::IGraphicsCaptureItemInterop, IMemoryBufferByteAccess,
                    RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED,
                },
            },
            UI::WindowsAndMessaging::{
                GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId, IsIconic,
                IsWindowVisible,
            },
        },
    };
    fn fail(text: &str) -> Error {
        Error::new(E_FAIL, text)
    }

    // A process-list snapshot only provides executable metadata. No handle to
    // the Dota process is opened, even when a second check is needed.
    fn named_dota(pid: u32) -> bool {
        unsafe {
            let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return false;
            };
            let mut row = PROCESSENTRY32W {
                dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            let mut valid = Process32FirstW(snapshot, &mut row).is_ok();
            let mut matched = false;
            while valid {
                if row.th32ProcessID == pid {
                    let n = row
                        .szExeFile
                        .iter()
                        .position(|v| *v == 0)
                        .unwrap_or(row.szExeFile.len());
                    matched = String::from_utf16_lossy(&row.szExeFile[..n])
                        .eq_ignore_ascii_case("dota2.exe");
                    break;
                }
                valid = Process32NextW(snapshot, &mut row).is_ok();
            }
            let _ = CloseHandle(snapshot);
            matched
        }
    }

    fn game() -> Result<(HWND, u32)> {
        verify_window(unsafe { GetForegroundWindow() })
    }

    fn verify_window(window: HWND) -> Result<(HWND, u32)> {
        unsafe {
            if window.is_invalid()
                || !IsWindowVisible(window).as_bool()
                || IsIconic(window).as_bool()
            {
                return Err(fail(NOT_FOCUSED));
            }
            let mut title = [0u16; 256];
            let n = GetWindowTextW(window, &mut title);
            let mut pid = 0;
            if n <= 0
                || !String::from_utf16_lossy(&title[..n as usize])
                    .to_ascii_lowercase()
                    .starts_with("dota 2")
                || GetWindowThreadProcessId(window, Some(&mut pid)) == 0
                || pid == 0
                || !named_dota(pid)
            {
                return Err(fail(NOT_FOCUSED));
            }
            Ok((window, pid))
        }
    }

    fn device() -> Result<IDirect3DDevice> {
        unsafe {
            let mut d3d: Option<ID3D11Device> = None;
            D3D11CreateDevice(
                None,
                D3D_DRIVER_TYPE_HARDWARE,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut d3d),
                None,
                None,
            )?;
            let dxgi: IDXGIDevice = d3d
                .ok_or_else(|| fail("Direct3D capture unavailable."))?
                .cast()?;
            CreateDirect3D11DeviceFromDXGIDevice(&dxgi)?.cast()
        }
    }

    fn validate_size(width: u32, height: u32) -> Result<()> {
        if width < 16
            || height < 16
            || width > 10000
            || height > 10000
            || width as u64 * height as u64 > 36_000_000
        {
            return Err(fail(
                "Choose an image under 36 megapixels with dimensions from 16 to 10,000 pixels.",
            ));
        }
        Ok(())
    }

    fn frame() -> Result<SoftwareBitmap> {
        let target = game()?;
        if !GraphicsCaptureSession::IsSupported()? {
            return Err(fail(
                "Windows window capture is unavailable. Try a screenshot instead.",
            ));
        }
        let interop: IGraphicsCaptureItemInterop = factory::<GraphicsCaptureItem, _>()?;
        // Windows supplies frames from this HWND only. We never request a monitor.
        let item: GraphicsCaptureItem = unsafe { interop.CreateForWindow(target.0)? };
        let size = item.Size()?;
        validate_size(size.Width as u32, size.Height as u32)?;
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &device()?,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            1,
            size,
        )?;
        let session = pool.CreateCaptureSession(&item)?;
        let _ = session.SetIsCursorCaptureEnabled(false);
        let (tx, rx) = mpsc::sync_channel(1);
        let handler =
            TypedEventHandler::<Direct3D11CaptureFramePool, IInspectable>::new(move |_, _| {
                let _ = tx.try_send(());
                Ok(())
            });
        let token = pool.FrameArrived(&handler)?;
        let result = (|| {
            if game()? != target {
                return Err(fail(NOT_FOCUSED));
            }
            session.StartCapture()?;
            rx.recv_timeout(Duration::from_millis(850))
                .map_err(|_| fail("No Dota frame received. Try borderless window mode."))?;
            let frame = pool.TryGetNextFrame()?;
            let content = frame.ContentSize()?;
            if content.Width != size.Width || content.Height != size.Height {
                return Err(fail("The game window resized. Scan again."));
            }
            let copy = SoftwareBitmap::CreateCopyWithAlphaFromSurfaceAsync(
                &frame.Surface()?,
                BitmapAlphaMode::Ignore,
            )?
            .join();
            let _ = frame.Close();
            copy
        })();
        let _ = pool.RemoveFrameArrived(token);
        let _ = session.Close();
        let _ = pool.Close();
        if game()? != target {
            return Err(fail(NOT_FOCUSED));
        }
        result
    }

    fn decode(bytes: &[u8]) -> Result<SoftwareBitmap> {
        let id = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            BitmapDecoder::PngDecoderId()?
        } else if bytes.starts_with(&[255, 216, 255]) {
            BitmapDecoder::JpegDecoderId()?
        } else {
            return Err(fail("Choose a PNG or JPEG screenshot."));
        };
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::new()?;
        writer.WriteBytes(bytes)?;
        stream.WriteAsync(&writer.DetachBuffer()?)?.join()?;
        stream.Seek(0)?;
        let decoder = BitmapDecoder::CreateWithIdAsync(id, &stream)?.join()?;
        validate_size(decoder.PixelWidth()?, decoder.PixelHeight()?)?;
        // Match the raw window's RGB samples. Recordings can carry gamma
        // metadata that otherwise shifts the red and gold price thresholds.
        decoder
            .GetSoftwareBitmapTransformedAsync(
                BitmapPixelFormat::Bgra8,
                BitmapAlphaMode::Ignore,
                &BitmapTransform::new()?,
                ExifOrientationMode::IgnoreExifOrientation,
                ColorManagementMode::DoNotColorManage,
            )?
            .join()
    }

    fn jpeg(bitmap: &SoftwareBitmap, width: u32, height: u32, limit: u32) -> Result<Vec<u8>> {
        let target = InMemoryRandomAccessStream::new()?;
        let encoder =
            BitmapEncoder::CreateAsync(BitmapEncoder::JpegEncoderId()?, &target)?.join()?;
        encoder.SetSoftwareBitmap(bitmap)?;
        let scaled = width.min(limit);
        let transform = encoder.BitmapTransform()?;
        transform.SetScaledWidth(scaled)?;
        transform.SetScaledHeight(((height * scaled + width / 2) / width).max(1))?;
        encoder.FlushAsync()?.join()?;
        target.Seek(0)?;
        let count = target.Size()? as u32;
        let buffer = target
            .ReadAsync(&Buffer::Create(count)?, count, InputStreamOptions::None)?
            .join()?;
        let mut bytes = vec![0; count as usize];
        DataReader::FromBuffer(&buffer)?.ReadBytes(&mut bytes)?;
        Ok(bytes)
    }
    fn preview(bitmap: &SoftwareBitmap, width: u32, height: u32) -> Result<String> {
        let bytes = jpeg(bitmap, width, height, 1400)?;
        let mut url = "data:image/jpeg;base64,".to_string();
        STANDARD.encode_string(bytes, &mut url);
        Ok(url)
    }

    // The shop is centered and scales with HUD height. Only run the second OCR
    // pass when two separate cards have matching TOTAL labels in this layout.
    const CENTERS: [usize; 3] = [1112, 1515, 1918];
    const STRIP_WIDTH: usize = 2400;
    const STRIP_HEIGHT: usize = 660;

    #[derive(Clone, Copy, PartialEq)]
    enum Field {
        Title,
        Total,
        Augment,
        Discount,
        Life,
    }

    struct Crop {
        field: Field,
        source: (usize, usize),
        size: (usize, usize),
        dest: (usize, usize),
    }

    // Coordinates in the 3440 x 1440 reference frame and the packed, unscaled
    // OCR image. Keep the TOTAL labels for context and suppress struck prices.
    fn crops() -> Vec<Crop> {
        use Field::*;
        let mut regions = Vec::with_capacity(9);
        for (i, x) in CENTERS.into_iter().enumerate() {
            regions.push(Crop {
                field: Title,
                source: (x - 193, 156),
                size: (386, 40),
                dest: (i * 400 + 7, 0),
            });
            regions.push(Crop {
                field: Total,
                source: (x - 96, 326),
                size: (152, 40),
                dest: (i * 400 + 104, 40),
            });
        }
        regions.push(Crop {
            field: Augment,
            source: (2274, 320),
            size: (59, 90),
            dest: (120, 95),
        });
        regions.push(Crop {
            field: Discount,
            source: (2316, 480),
            size: (59, 250),
            dest: (510, 80),
        });
        regions.push(Crop {
            field: Life,
            source: (2274, 1086),
            size: (60, 46),
            dest: (920, 95),
        });
        regions
    }

    fn contrast(field: Field, b: u8, g: u8, r: u8) -> u8 {
        if matches!(field, Field::Title | Field::Total) {
            return (((r as f32 + g as f32 + b as f32) / 3.0 - 60.) * 1.85) as u8;
        }
        // Only gold and red digits survive in the secondary quotes. The
        // augment card dims after purchase, so it needs a higher threshold.
        let (threshold, floor, gain) = if field == Field::Augment {
            (145, 100., 2.3)
        } else {
            (125, 95., 1.65)
        };
        if r >= threshold && r.saturating_sub(b) > 80 && g > 40 && r > g {
            ((r as f32 - floor) * gain) as u8
        } else {
            0
        }
    }

    fn shop_strip(
        image: &SoftwareBitmap,
        regions: &[Crop],
        left: f32,
        scale: f32,
    ) -> Result<SoftwareBitmap> {
        let (width, height) = (image.PixelWidth()?, image.PixelHeight()?);
        let lock = image.LockBuffer(BitmapBufferAccessMode::Read)?;
        let plane = lock.GetPlaneDescription(0)?;
        let access: IMemoryBufferByteAccess = lock.CreateReference()?.cast()?;
        let (mut data, mut len) = (std::ptr::null_mut(), 0);
        unsafe { access.GetBuffer(&mut data, &mut len)? };
        if data.is_null()
            || plane.StartIndex < 0
            || plane.Width != width
            || plane.Height != height
            || plane.Stride < 4 * width
            || plane.StartIndex as i64 + plane.Stride as i64 * plane.Height as i64 > len as i64
        {
            return Err(fail("Unsupported bitmap layout."));
        }
        // SAFETY: Windows holds the read lock and the reference above keeps
        // the buffer alive until pixel access is complete. Only read BGRA8.
        let pixels = unsafe { std::slice::from_raw_parts(data, len as usize) };
        let mut strip = vec![0; STRIP_WIDTH * STRIP_HEIGHT];
        for region in regions {
            let (w, h) = region.size;
            let mut row = [0u8; 386];
            for y in 0..h {
                let sy = ((region.source.1 + y) as f32 * scale).round() as usize;
                let start = plane.StartIndex as usize + sy * plane.Stride as usize;
                for (x, luma) in row[..w].iter_mut().enumerate() {
                    let sx = (left + (region.source.0 + x) as f32 * scale).round() as usize;
                    let p = start + sx * 4;
                    *luma = contrast(region.field, pixels[p], pixels[p + 1], pixels[p + 2]);
                }
                // Suppress long horizontal gold dividers crossing the prices.
                if w <= 60 && row[..w].iter().filter(|&&v| v > 20).count() > 44 {
                    continue;
                }
                let dst = (region.dest.1 + y) * 2 * STRIP_WIDTH + region.dest.0 * 2;
                for (x, &v) in row[..w].iter().enumerate() {
                    strip[dst + x * 2..dst + x * 2 + 2].fill(v);
                }
                strip.copy_within(dst..dst + 2 * w, dst + STRIP_WIDTH);
            }
        }
        let writer = DataWriter::new()?;
        writer.WriteBytes(&strip)?;
        SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
            &writer.DetachBuffer()?,
            BitmapPixelFormat::Gray8,
            STRIP_WIDTH as i32,
            STRIP_HEIGHT as i32,
            BitmapAlphaMode::Ignore,
        )
    }

    fn price_token(raw: &str) -> Option<&str> {
        let token = raw.trim_matches(['\'', '’']);
        let digits = |s: &str| s.bytes().all(|b| b.is_ascii_digit());
        let valid = match token.split_once(',') {
            Some((a, b)) => a.len() == 1 && b.len() == 3 && digits(a) && digits(b),
            None => (2..=4).contains(&token.len()) && digits(token),
        };
        valid.then_some(token)
    }

    fn shop_words(
        image: &SoftwareBitmap,
        engine: &OcrEngine,
        words: &[Word],
    ) -> Result<(Vec<Word>, Vec<Word>)> {
        let width = image.PixelWidth()? as f32;
        let scale = image.PixelHeight()? as f32 / 1440.;
        let left = width / 2. - 1720. * scale;
        let mut prices = Vec::new();
        let mut titles = Vec::new();
        let anchors = CENTERS
            .into_iter()
            .filter(|&x| {
                words.iter().any(|w| {
                    ((w.y + w.h / 2.) / scale - 347.).abs() < 12.
                        && ((w.x + w.w / 2. - left) / scale - (x as f32 - 52.)).abs() < 28.
                        && w.text.trim_end_matches(':').eq_ignore_ascii_case("total")
                })
            })
            .count();
        if scale < 0.5 || width < 1620. * scale || anchors < 2 {
            return Ok((prices, titles));
        }
        let regions = crops();
        let strip = shop_strip(image, &regions, left, scale)?;
        for line in engine.RecognizeAsync(&strip)?.join()?.Lines()? {
            for w in line.Words()? {
                let b = w.BoundingRect()?;
                let cx = (b.X + b.Width / 2.) / 2.;
                let cy = (b.Y + b.Height / 2.) / 2.;
                let Some(crop) = regions.iter().find(|c| {
                    (c.dest.0 as f32..(c.dest.0 + c.size.0) as f32).contains(&cx)
                        && (c.dest.1 as f32..(c.dest.1 + c.size.1) as f32).contains(&cy)
                }) else {
                    continue;
                };
                let raw = w.Text()?.to_string_lossy();
                let (text, dest) = if crop.field == Field::Title {
                    (raw, &mut titles)
                } else if let Some(token) = price_token(&raw) {
                    (token.to_string(), &mut prices)
                } else {
                    continue;
                };
                dest.push(Word {
                    text,
                    x: left + (crop.source.0 as f32 + b.X / 2. - crop.dest.0 as f32) * scale,
                    y: (crop.source.1 as f32 + b.Y / 2. - crop.dest.1 as f32) * scale,
                    w: b.Width * scale / 2.,
                    h: b.Height * scale / 2.,
                });
            }
        }
        Ok((prices, titles))
    }

    // Preserve the tiny HUD markers at native resolution. The JPEG preview
    // is for review and is too small to distinguish a border from the fill.
    fn region(image: &SoftwareBitmap, x: i32, y: i32, w: i32, h: i32) -> Result<Vec<u8>> {
        if x < 0
            || y < 0
            || w < 1
            || h < 1
            || w > 2048
            || h > 3072
            || x + w > image.PixelWidth()?
            || y + h > image.PixelHeight()?
        {
            return Err(fail("Outside the inventory area."));
        }
        let lock = image.LockBuffer(BitmapBufferAccessMode::Read)?;
        let plane = lock.GetPlaneDescription(0)?;
        let reference = lock.CreateReference()?;
        let access: IMemoryBufferByteAccess = reference.cast()?;
        let (mut data, mut len) = (std::ptr::null_mut(), 0);
        unsafe { access.GetBuffer(&mut data, &mut len)? };
        if data.is_null()
            || plane.StartIndex < 0
            || plane.Width != image.PixelWidth()?
            || plane.Height != image.PixelHeight()?
            || plane.Stride < plane.Width * 4
            || plane.StartIndex as i64 + plane.Stride as i64 * plane.Height as i64 > len as i64
        {
            return Err(fail("Unsupported inventory image layout."));
        }
        // SAFETY: both live capture and decoding supply BGRA8. The read lock
        // and its reference stay alive through the bounded copy below.
        let src = unsafe { std::slice::from_raw_parts(data, len as usize) };
        let mut out = Vec::with_capacity((w * h * 4) as usize);
        for row in y..y + h {
            let start =
                plane.StartIndex as usize + row as usize * plane.Stride as usize + 4 * x as usize;
            for p in src[start..start + 4 * w as usize].chunks_exact(4) {
                out.extend_from_slice(&[p[2], p[1], p[0], 255]);
            }
        }
        Ok(out)
    }

    fn inventory(image: &SoftwareBitmap, width: u32, height: u32) -> Result<Hud> {
        let s = height as f32 / 1440.;
        let x = (width as f32 / 2. + 180. * s).round() as i32;
        let y = (1240. * s).round() as i32;
        let w = (290. * s).round() as i32;
        let h = (150. * s).round() as i32;
        let bytes = region(image, x, y, w, h)?;
        Ok(Hud {
            width: w as u32,
            height: h as u32,
            rgba: STANDARD.encode(bytes),
        })
    }

    fn beside_inventory(image: &SoftwareBitmap, width: u32, height: u32) -> Result<Hud> {
        let s = height as f32 / 1440.;
        let x = (width as f32 / 2. + 465. * s).round() as i32;
        let y = (1284. * s).round() as i32;
        let w = (60. * s).round() as i32;
        let h = (156. * s).round() as i32;
        let bytes = region(image, x, y, w, h)?;
        Ok(Hud {
            width: w as u32,
            height: h as u32,
            rgba: STANDARD.encode(bytes),
        })
    }

    // Small numbers over the animated portrait. Keep only neutral bright
    // pixels, or the green of a bonus, stop short of the icons, and enlarge
    // before reading.
    fn hero_stats(image: &SoftwareBitmap, engine: &OcrEngine) -> Result<Vec<Word>> {
        #[derive(Clone, Copy, PartialEq)]
        enum Ink {
            Grey,
            Green,
            /// Only there because a lone small number goes unread.
            Company,
        }
        use Ink::*;
        const ZOOM: usize = 4;
        const PAD: usize = 24;
        const SPEED: (f32, f32, f32, Ink) = (1290., 0., 67., Company);
        let s = image.PixelHeight()? as f32 / 1440.;
        let left = image.PixelWidth()? as f32 / 2. - 394. * s;
        let h = (26. * s).round() as usize;
        let sh = h * ZOOM + 2 * PAD;
        let mut out = Vec::new();
        // Top, indent, width and ink. The percent sign after magic resistance
        // reads as extra digits. Damage and armor may end in a green bonus.
        for rows in [
            &[(1290., 0., 67., Grey)][..],
            &[(1349., 0., 53., Grey)],
            &[
                (1257., -10., 78., Grey),
                SPEED,
                (1316., 12., 56., Grey),
                SPEED,
            ],
            &[
                (1257., 28., 40., Green),
                SPEED,
                (1316., 30., 38., Green),
                SPEED,
            ],
        ] {
            let mut pieces = Vec::new();
            let mut sw = PAD;
            for &(row, indent, span, ink) in rows {
                let (w, from, top) = ((span * s).round() as usize, left + indent * s, row * s);
                let (x, y) = (from.round() as i32, top.round() as i32);
                let mut bytes = region(image, x, y, w as i32, h as i32)?;
                let mut green = 0;
                for p in bytes.chunks_exact_mut(4) {
                    let v = if ink == Green {
                        // The portrait glows teal and yellow. Text is neither.
                        p[1].saturating_sub(p[0].max(p[2])).saturating_mul(2)
                    } else {
                        p[0].min(p[1]).min(p[2])
                    };
                    green += usize::from(ink == Green && v > 130);
                    p[0] = v;
                }
                // Say that a bonus is there. One digit after a sign goes unread.
                if green as f32 > 16. * s * s {
                    out.push(Word {
                        text: "+".into(),
                        x: from,
                        y: top,
                        w: 1.,
                        h: h as f32,
                    });
                }
                pieces.push((sw, w, (from, top), ink, bytes));
                sw += w * ZOOM + PAD;
            }
            let mut strip = vec![0u8; sw * sh];
            for (start, w, _, _, bytes) in &pieces {
                let at = |x: usize, y: usize| {
                    f32::from(bytes[(y.min(h - 1) * w + x.min(w - 1)) * 4])
                };
                for y in 0..h * ZOOM {
                    for x in 0..w * ZOOM {
                        let (fx, fy) = (x as f32 / ZOOM as f32, y as f32 / ZOOM as f32);
                        let (ix, iy) = (fx as usize, fy as usize);
                        let (dx, dy) = (fx - ix as f32, fy - iy as f32);
                        let v = (at(ix, iy) * (1. - dx) + at(ix + 1, iy) * dx) * (1. - dy)
                            + (at(ix, iy + 1) * (1. - dx) + at(ix + 1, iy + 1) * dx) * dy;
                        strip[(y + PAD) * sw + x + start] = ((v - 95.) * 2.2) as u8;
                    }
                }
            }
            let writer = DataWriter::new()?;
            writer.WriteBytes(&strip)?;
            let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
                &writer.DetachBuffer()?,
                BitmapPixelFormat::Gray8,
                sw as i32,
                sh as i32,
                BitmapAlphaMode::Ignore,
            )?;
            for line in engine.RecognizeAsync(&bitmap)?.join()?.Lines()? {
                for word in line.Words()? {
                    let b = word.BoundingRect()?;
                    let middle = b.X + b.Width / 2.;
                    let Some((start, _, (from, top), ink, _)) =
                        pieces.iter().rev().find(|p| middle >= p.0 as f32)
                    else {
                        continue;
                    };
                    if *ink == Company {
                        continue;
                    }
                    let sign = if *ink == Green { "+" } else { "" };
                    out.push(Word {
                        text: sign.to_owned() + &word.Text()?.to_string_lossy(),
                        x: from + (b.X - *start as f32) / ZOOM as f32,
                        y: top + (b.Y - PAD as f32) / ZOOM as f32,
                        w: b.Width / ZOOM as f32,
                        h: b.Height / ZOOM as f32,
                    });
                }
            }
        }
        Ok(out)
    }

    // An item hover or socket tool can expose specific effect lines.
    // Never feed contrast OCR into shop recognition, even when both overlap.
    fn read_socket_labels(
        image: &SoftwareBitmap,
        engine: &OcrEngine,
        words: &[Word],
    ) -> Result<Vec<Word>> {
        let s = image.PixelHeight()? as f32 / 1440.;
        let center = image.PixelWidth()? as f32 / 2.;
        let text = |w: &Word| {
            w.text
                .trim_matches(|c: char| !c.is_ascii_alphanumeric())
                .to_ascii_lowercase()
        };
        let head = words.iter().find(|w| {
            text(w) == "augments" && w.y > 240. * s && w.y < 1140. * s && w.x > center - 180. * s
        });
        let modal = words.iter().any(|w| {
            w.y > 890. * s
                && w.y < 960. * s
                && matches!(
                    text(w).as_str(),
                    "cleanse" | "eldritch" | "duplicate" | "extract" | "upgrade" | "augment"
                )
        });
        let rect = if let Some(word) = head {
            Some((
                word.x - 7. * s,
                word.y + 16. * s,
                330. * s,
                1228. * s - word.y,
            ))
        } else if modal {
            words
                .iter()
                .find(|w| {
                    w.y > 540. * s
                        && w.y < 940. * s
                        && w.x > center - 160. * s
                        && matches!(
                            text(w).as_str(),
                            "legendary"
                                | "ancient"
                                | "rare"
                                | "uncommon"
                                | "common"
                                | "divine"
                                | "immortal"
                        )
                })
                .map(|w| {
                    (
                        w.x + w.w / 2. - 203. * s,
                        w.y - 107. * s,
                        406. * s,
                        166. * s,
                    )
                })
        } else {
            None
        };
        let Some((x, y, width, height)) = rect else {
            return Ok(vec![]);
        };
        label_crop(image, engine, (x, y, width, height), Label::Socket)
    }

    #[derive(Clone, Copy)]
    enum Label {
        Socket,
        Penalty,
        Rescue,
        Owned,
    }

    // The small signed value on a red card and the dark green OWNED label
    // regularly disappear in full-frame OCR. Retry just those lines and
    // keep their coordinates separate from shop prices and inventory text.
    fn component_labels(
        image: &SoftwareBitmap,
        engine: &OcrEngine,
        words: &[Word],
    ) -> Result<Vec<Word>> {
        let s = image.PixelHeight()? as f32 / 1440.;
        let center = image.PixelWidth()? as f32 / 2.;
        // Crumpy's card footer is smaller than the description. Read each
        // footer independently so a percentage in the body cannot fill a
        // missing number on a penalty. The choice reader checks both layers.
        let anchor = |label: &str, dx: f32, y: f32| {
            words.iter().any(|w| {
                w.text.trim_end_matches('!').eq_ignore_ascii_case(label)
                    && (w.x + w.w / 2. - center - dx * s).abs() < 25. * s
                    && (w.y + w.h / 2. - y * s).abs() < 16. * s
            })
        };
        // Small percentages in rescue descriptions may vanish in the main
        // pass. Two-card boards place the first option further to the right.
        let pair = anchor("bashy", -342., 475.);
        if pair
            || (["tubby", "keeno", "zappy", "splashy"]
                .iter()
                .any(|name| anchor(name, -512., 475.))
                && anchor("thanks", -586., 514.))
        {
            let mut labels = Vec::new();
            let offsets: &[f32] = if pair { &[44.] } else { &[-126., 215.] };
            let (top, height) = if pair {
                (617., 123.)
            } else if anchor("keeno", -512., 475.) || anchor("zappy", -512., 475.) {
                (630., 120.)
            } else {
                (630., 78.)
            };
            for &offset in offsets {
                let rect = (center + (offset - 157.) * s, top * s, 314. * s, height * s);
                labels.extend(label_crop(image, engine, rect, Label::Rescue)?);
            }
            return Ok(labels);
        }
        if anchor("crumpy", -631., 430.)
            && (anchor("reward", -563., 468.) || anchor("souvenir", -540., 468.))
        {
            let mut labels = Vec::new();
            for offset in [-208., 215., 637.] {
                let rect = (center + (offset - 173.) * s, 933. * s, 346. * s, 50. * s);
                labels.extend(label_crop(image, engine, rect, Label::Penalty)?);
            }
            return Ok(labels);
        }
        let columns = [-606., -203., 200.].map(|offset| center + offset * s);
        let total = |x: f32| {
            words.iter().any(|w| {
                (w.x - x + 93. * s).abs() < 12. * s
                    && (w.y - 340. * s).abs() < 8. * s
                    && w.text.trim_end_matches(':').eq_ignore_ascii_case("total")
            })
        };
        let shop = columns.iter().filter(|&&x| total(x)).count() >= 2;
        let hover = words
            .iter()
            .find(|w| w.x > center && w.y > 240. * s && w.text.eq_ignore_ascii_case("augments"));
        if !shop && hover.is_none() {
            return Ok(vec![]);
        }
        let mut labels = Vec::new();
        for w in words
            .iter()
            .filter(|w| {
                let x = w.x + w.w / 2.;
                w.y > 390. * s
                    && w.y < 1190. * s
                    && w.text.eq_ignore_ascii_case("eldritch")
                    && ((shop && columns.iter().any(|&c| (c - x).abs() < 9. * s))
                        || hover.is_some_and(|h| (h.x + 157. * s - x).abs() < 9. * s))
            })
            .take(4)
        {
            let rect = (w.x + w.w / 2. - 166. * s, w.y - 79. * s, 245. * s, 56. * s);
            labels.extend(label_crop(image, engine, rect, Label::Penalty)?);
        }
        if shop {
            for w in words
                .iter()
                .filter(|w| {
                    w.y > 390. * s
                        && w.y < 1080. * s
                        && columns.iter().any(|&c| (c - 70. * s - w.x).abs() < 5. * s)
                        && w.h >= 13. * s
                        && w.text.starts_with(char::is_alphabetic)
                        && !words.iter().any(|v| {
                            (v.y - w.y - 23. * s).abs() < 7. * s
                                && v.x >= w.x - 5. * s
                                && v.x < w.x + 130. * s
                        })
                })
                .take(4)
            {
                let rect = (w.x - 12. * s, w.y + 10. * s, 130. * s, 35. * s);
                labels.extend(
                    label_crop(image, engine, rect, Label::Owned)?
                        .into_iter()
                        .filter(|word| word.text.eq_ignore_ascii_case("owned")),
                );
            }
        }
        Ok(labels)
    }

    // Raised prices and small percentages on ingredient cards often vanish in
    // the full-frame pass, which hid whole cards from the shop. Stack each
    // card's price row, then its effect lines, and read each stack once.
    fn card_rows(
        image: &SoftwareBitmap,
        engine: &OcrEngine,
        words: &[Word],
    ) -> Result<(Vec<Word>, Vec<Word>, Vec<Word>)> {
        let s = image.PixelHeight()? as f32 / 1440.;
        let center = image.PixelWidth()? as f32 / 2.;
        let columns = [-606., -203., 200.].map(|offset| center + offset * s);
        let shown = columns
            .iter()
            .filter(|&&x| {
                words.iter().any(|w| {
                    (w.x - x + 93. * s).abs() < 12. * s
                        && (w.y - 340. * s).abs() < 8. * s
                        && w.text.trim_end_matches(':').eq_ignore_ascii_case("total")
                })
            })
            .count();
        if shown < 2 || s < 0.5 {
            return Ok((vec![], vec![], vec![]));
        }
        let titles: Vec<&Word> = words
            .iter()
            .filter(|w| {
                w.y > 390. * s
                    && w.y < 1080. * s
                    && w.h >= 13. * s
                    && w.text.starts_with(char::is_alphabetic)
                    && columns.iter().any(|&c| (c - 70. * s - w.x).abs() < 5. * s)
            })
            .take(12)
            .collect();
        let price = titles
            .iter()
            .map(|w| (w.x - 4. * s, w.y + 15. * s))
            .collect::<Vec<_>>();
        // Bonus and penalty lines whose number is gone: read what follows the colon.
        let right = |w: &Word| w.x + w.w;
        let values = words
            .iter()
            .filter(|w| {
                w.text.ends_with([':', '.'])
                    && w.text.len() > 3
                    && w.y > 240. * s
                    && w.y < 1080. * s
                    && w.x > columns[0] - 170. * s
                    && w.x < center + 640. * s
                    && !w.text.eq_ignore_ascii_case("total:")
                    && !words.iter().any(|v| {
                        (v.y + v.h / 2. - w.y - w.h / 2.).abs() < 8. * s
                            && v.x >= right(w) - 2. * s
                            && v.x < right(w) + 30. * s
                            && v.text.contains(|c: char| c.is_ascii_digit())
                    })
            })
            .take(16)
            .filter_map(|w| {
                // A long label leaves its number at the start of the next line.
                let line = columns
                    .iter()
                    .map(|c| c - 153. * s)
                    .chain([center + 451. * s])
                    .rfind(|&left| left < w.x + 8. * s)?;
                let y = w.y + w.h / 2. - 11. * s;
                let known = words.iter().any(|v| {
                    (v.x - line).abs() < 8. * s
                        && (v.y + v.h / 2. - y - 30. * s).abs() < 6. * s
                        && v.text.contains(|c: char| c.is_ascii_digit())
                });
                (!known).then_some([
                    (right(w) + 1. * s, y),
                    (line - 5. * s, y + 19. * s),
                ])
            })
            .collect::<Vec<_>>();
        let mut body = titles
            .iter()
            .map(|w| (w.x - 88. * s, w.y + 92. * s))
            .collect::<Vec<_>>();
        // The separate augment card has the same two effect lines.
        body.push((center + 446. * s, 250. * s));
        Ok((
            stacked(image, engine, &price, (172. * s, 32. * s), true)?,
            stacked(image, engine, &body, (238. * s, 66. * s), false)?,
            values_beside(image, &values, (84. * s, 22. * s))?,
        ))
    }

    fn stacked(
        image: &SoftwareBitmap,
        engine: &OcrEngine,
        spots: &[(f32, f32)],
        size: (f32, f32),
        price: bool,
    ) -> Result<Vec<Word>> {
        const ZOOM: usize = 2;
        const GAP: usize = 24;
        let (w, h) = (size.0.round() as usize, size.1.round() as usize);
        let spots: Vec<(i32, i32)> = spots
            .iter()
            .map(|p| (p.0.round() as i32, p.1.round() as i32))
            .filter(|p| p.1 + (h as i32) < image.PixelHeight().unwrap_or(0))
            .collect();
        let (sw, step) = (w * ZOOM + 2 * GAP, h * ZOOM + GAP);
        let sh = spots.len() * step + GAP;
        if spots.is_empty() || sw.max(sh) > OcrEngine::MaxImageDimension()? as usize {
            return Ok(vec![]);
        }
        let mut strip = vec![0u8; sw * sh];
        for (i, &(x, y)) in spots.iter().enumerate() {
            let rgba = region(image, x, y, w as i32, h as i32)?;
            let at = |x: usize, y: usize| {
                let p = &rgba[(y.min(h - 1) * w + x.min(w - 1)) * 4..];
                if price {
                    // Gold and red digits only. The old price is struck in grey.
                    f32::from(contrast(Field::Discount, p[2], p[1], p[0]))
                } else {
                    f32::from(p[0].min(p[1]).min(p[2]).saturating_sub(60)) * 1.6
                }
            };
            for row in 0..h * ZOOM {
                for col in 0..w * ZOOM {
                    let (fx, fy) = (col as f32 / ZOOM as f32, row as f32 / ZOOM as f32);
                    let (ix, iy) = (fx as usize, fy as usize);
                    let (dx, dy) = (fx - ix as f32, fy - iy as f32);
                    let v = (at(ix, iy) * (1. - dx) + at(ix + 1, iy) * dx) * (1. - dy)
                        + (at(ix, iy + 1) * (1. - dx) + at(ix + 1, iy + 1) * dx) * dy;
                    strip[(GAP + i * step + row) * sw + GAP + col] = v.min(255.) as u8;
                }
            }
        }
        let writer = DataWriter::new()?;
        writer.WriteBytes(&strip)?;
        let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
            &writer.DetachBuffer()?,
            BitmapPixelFormat::Gray8,
            sw as i32,
            sh as i32,
            BitmapAlphaMode::Ignore,
        )?;
        let zoom = ZOOM as f32;
        let mut out = Vec::new();
        for line in engine.RecognizeAsync(&bitmap)?.join()?.Lines()? {
            for word in line.Words()? {
                let b = word.BoundingRect()?;
                let row = b.Y + b.Height / 2. - GAP as f32;
                let i = (row.max(0.) / step as f32) as usize;
                let Some(&(x, y)) = spots.get(i) else {
                    continue;
                };
                #[cfg(test)]
                if std::env::var_os("AEGIS_SHOW_CARDS").is_some() {
                    println!("CARD {price} {i} {:?}", word.Text()?.to_string_lossy());
                }
                out.push(Word {
                    text: word.Text()?.to_string_lossy(),
                    x: x as f32 + (b.X - GAP as f32) / zoom,
                    y: y as f32 + (b.Y - (GAP + i * step) as f32) / zoom,
                    w: b.Width / zoom,
                    h: b.Height / zoom,
                });
            }
        }
        Ok(out)
    }

    // The number after each of these labels, which the reader left out.
    fn values_beside(
        image: &SoftwareBitmap,
        spots: &[[(f32, f32); 2]],
        (w, h): (f32, f32),
    ) -> Result<Vec<Word>> {
        let s = image.PixelHeight()? as f32 / 1440.;
        let mut out = vec![];
        let (cols, rows) = (w.round() as i32, h.round() as i32);
        for spot in spots {
            let found = spot.iter().find_map(|&(x, y)| {
                let (left, top) = (x.round() as i32, y.round() as i32);
                let rgba = region(image, left, top, cols, rows).ok()?;
                // Magic damage is light blue and physical damage red, not white.
                let light: Vec<u8> = rgba
                    .chunks(4)
                    .map(|p| {
                        let (low, high) = (p[0].min(p[2]), p[0].max(p[2]));
                        if high > 150 && high - low > 40 && (p[1] > 110 || high > 185) {
                            high
                        } else {
                            p[0].min(p[1]).min(p[2])
                        }
                    })
                    .collect();
                let text = crate::digits::read(&light, cols as usize, rows as usize, s);
                #[cfg(test)]
                if std::env::var_os("AEGIS_SHOW_CARDS").is_some() {
                    println!("VALUE {left},{top} {text:?}");
                }
                Some((text?, x, y))
            });
            if let Some((text, x, y)) = found {
                out.push(Word {
                    x: x + 5. * s,
                    y: y + 4. * s,
                    w: text.len() as f32 * 9. * s,
                    h: h - 8. * s,
                    text,
                });
            }
        }
        Ok(out)
    }

    fn label_crop(
        image: &SoftwareBitmap,
        engine: &OcrEngine,
        (x, y, width, height): (f32, f32, f32, f32),
        kind: Label,
    ) -> Result<Vec<Word>> {
        let (x, y) = (x.round() as i32, y.round() as i32);
        let (w, h) = (
            (width.round() as i32).min(image.PixelWidth()? - x),
            (height.round() as i32).min(image.PixelHeight()? - y),
        );
        if x < 0
            || y < 0
            || w < 48
            || h < 16
            || 2 * w.max(h) > OcrEngine::MaxImageDimension()? as i32
        {
            return Ok(vec![]);
        };
        let rgba = region(image, x, y, w, h)?;
        let stride = (w * 2) as usize;
        let mut buffer = vec![0; stride * h as usize * 2];
        for (r, row) in rgba.chunks_exact(w as usize * 4).enumerate() {
            let start = 2 * r * stride;
            for (i, p) in row.chunks_exact(4).enumerate() {
                let l = (p[0] as u16 + p[1] as u16 + p[2] as u16) / 3;
                let v = match kind {
                    Label::Socket => (l.saturating_sub(55) * 2).min(255) as u8,
                    Label::Penalty => l as u8,
                    Label::Rescue => (l.saturating_sub(125) * 3).min(255) as u8,
                    Label::Owned => p[1].saturating_sub(p[2]).saturating_mul(4),
                };
                buffer[start + i * 2..start + i * 2 + 2].fill(v);
            }
            buffer.copy_within(start..start + stride, start + stride);
        }
        // Smooth the 2x expansion only on penalty text. Nearest-neighbor
        // leaves the minus sign and percent symbol hard to segment.
        if matches!(kind, Label::Penalty | Label::Rescue) {
            let src = buffer.clone();
            for y in 0..2 * h as usize {
                for x in 0..stride {
                    let adjacent = |i: usize, n: usize| {
                        if i % 2 == 0 {
                            i.saturating_sub(1)
                        } else {
                            (i + 1).min(n - 1)
                        }
                    };
                    let u = adjacent(x, stride);
                    let v = adjacent(y, 2 * h as usize);
                    let pixel = |x, y| src[y * stride + x] as u16;
                    buffer[y * stride + x] =
                        ((9 * pixel(x, y) + 3 * pixel(u, y) + 3 * pixel(x, v) + pixel(u, v) + 8)
                            / 16) as u8;
                }
            }
        }
        let writer = DataWriter::new()?;
        writer.WriteBytes(&buffer)?;
        let crop = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
            &writer.DetachBuffer()?,
            BitmapPixelFormat::Gray8,
            w * 2,
            h * 2,
            BitmapAlphaMode::Ignore,
        )?;
        let mut labels = Vec::new();
        for line in engine.RecognizeAsync(&crop)?.join()?.Lines()? {
            for word in line.Words()? {
                let b = word.BoundingRect()?;
                labels.push(Word {
                    text: word.Text()?.to_string_lossy(),
                    x: x as f32 + b.X / 2.,
                    y: y as f32 + b.Y / 2.,
                    w: b.Width / 2.,
                    h: b.Height / 2.,
                });
            }
        }
        Ok(labels)
    }

    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { RoUninitialize() }
        }
    }

    #[cfg(test)]
    pub(super) fn read(bytes: Option<&[u8]>) -> Result<Scan> {
        read_session(bytes, 0)
    }
    pub(super) fn read_session(bytes: Option<&[u8]>, review_session: i64) -> Result<Scan> {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED)? }
        let _com = Apartment;
        let image = if let Some(bytes) = bytes {
            decode(bytes)?
        } else {
            frame()?
        };
        let captured = crate::live_review::now();
        let width = image.PixelWidth()? as u32;
        let height = image.PixelHeight()? as u32;
        let max = OcrEngine::MaxImageDimension()?;
        if width.max(height) > max {
            return Err(fail(&format!(
                "Windows OCR supports up to {max} pixels per side on this PC."
            )));
        }
        let lang = Language::CreateLanguage(&HSTRING::from("en-US"))?;
        let engine = OcrEngine::TryCreateFromLanguage(&lang).map_err(|_| {
            fail("English OCR unavailable. Add English OCR in Windows language options and restart Aegis.")
        })?;
        let recognition = engine.RecognizeAsync(&image)?;
        if bytes.is_none() && crate::live_review::wants(review_session, captured) {
            let jpg = jpeg(&image, width, height, width).ok();
            crate::live_review::frame(review_session, captured, jpg.as_deref());
        }
        if bytes.is_none() {
            keep(captured, &image);
        }
        let preview = preview(&image, width, height)?;
        let mut words = Vec::new();
        for line in recognition.join()?.Lines()? {
            for w in line.Words()? {
                let b = w.BoundingRect()?;
                words.push(Word {
                    text: w.Text()?.to_string_lossy(),
                    x: b.X,
                    y: b.Y,
                    w: b.Width,
                    h: b.Height,
                });
            }
        }
        // The original full-frame results are usable even when a particular
        // Windows OCR installation cannot read the optional contrast strip.
        let (prices, titles) = shop_words(&image, &engine, &words).unwrap_or_default();
        let (card_prices, card_words, values) =
            card_rows(&image, &engine, &words).unwrap_or_default();
        words.extend(values);
        let hud = inventory(&image, width, height).ok();
        let beside = beside_inventory(&image, width, height).ok();
        let stat_words = hero_stats(&image, &engine).unwrap_or_default();
        let socket_words = read_socket_labels(&image, &engine, &words).unwrap_or_default();
        let component_words = component_labels(&image, &engine, &words).unwrap_or_default();
        Ok(Scan {
            width,
            height,
            words,
            prices,
            titles,
            hud,
            socket_words,
            component_words,
            card_prices,
            card_words,
            stat_words,
            beside,
            preview,
            captured: bytes.is_none().then_some(captured),
        })
    }
    // The coach decides that a frame matters shortly after it was taken.
    static RECENT: std::sync::Mutex<Vec<(u64, SoftwareBitmap)>> = std::sync::Mutex::new(Vec::new());
    fn keep(captured: u64, image: &SoftwareBitmap) {
        let mut recent = RECENT.lock().unwrap_or_else(|e| e.into_inner());
        if recent.len() > 2 {
            recent.remove(0);
        }
        recent.push((captured, image.clone()));
    }
    pub(super) fn still(captured: u64) -> Option<Vec<u8>> {
        let image = RECENT
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .find(|f| f.0 == captured)
            .map(|f| f.1.clone())?;
        unsafe { RoInitialize(RO_INIT_MULTITHREADED).ok()? }
        let _com = Apartment;
        let width = image.PixelWidth().ok()? as u32;
        let height = image.PixelHeight().ok()? as u32;
        jpeg(&image, width, height, width).ok()
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn shop_fields_fit_the_crop_and_ignore_disabled_quotes() {
            for c in crops() {
                assert!(c.source.0 >= 1720 - 810 && c.source.0 + c.size.0 < 1720 + 810);
                assert!(c.source.1 + c.size.1 < 1440 && c.size.0 <= 386);
                assert!((c.dest.0 + c.size.0) * 2 <= STRIP_WIDTH);
                assert!((c.dest.1 + c.size.1) * 2 <= STRIP_HEIGHT);
            }
            assert!(contrast(Field::Discount, 45, 180, 230) > 0);
            assert!(contrast(Field::Augment, 20, 60, 200) > 0);
            assert_eq!(contrast(Field::Discount, 210, 210, 210), 0);
            assert_eq!(contrast(Field::Augment, 30, 50, 132), 0);
        }

        #[test]
        fn price_tokens_require_complete_digits() {
            assert_eq!(price_token("546'"), Some("546"));
            assert_eq!(price_token("3,051"), Some("3,051"));
            for incomplete in ["TOTAL:", "2,2", ",092", "2,OOO", "1.2", "11092", ""] {
                assert!(price_token(incomplete).is_none());
            }
        }

        #[test]
        fn recent_frames_can_be_saved_at_full_size() {
            unsafe { RoInitialize(RO_INIT_MULTITHREADED).unwrap() }
            let _com = Apartment;
            for t in 1..=4 {
                let image = SoftwareBitmap::Create(BitmapPixelFormat::Bgra8, 1920, 1080).unwrap();
                keep(t, &image);
            }
            assert!(still(1).is_none(), "only the last frames are kept");
            // The app asks from another thread than the one that captured.
            let jpg = std::thread::spawn(|| still(4)).join().unwrap().unwrap();
            let image = decode(&jpg).unwrap();
            assert_eq!(image.PixelWidth().unwrap(), 1920);
        }
        #[test]
        fn reject_wrong_format_and_bounds() {
            use tauri::ipc::InvokeBody;
            assert!(photo_body(&InvokeBody::default()).is_err());
            assert!(photo_body(&InvokeBody::Raw(vec![0; MAX_BYTES + 1])).is_err());
            assert_eq!(
                photo_body(&InvokeBody::Raw(vec![1, 2, 3])).unwrap(),
                &[1, 2, 3]
            );
            assert!(read(Some(b"bad data")).is_err());
            assert!(read(Some(b"\x89PNG\r\n\x1a\n")).is_err());
            assert!(validate_size(0, 100).is_err());
            assert!(validate_size(9000, 9000).is_err());
            assert!(validate_size(3840, 2160).is_ok());
        }
        #[test]
        #[ignore = "offline replay from length-prefixed PNG images on stdin"]
        fn replay_stream() {
            use std::io::{Read, Write};
            if std::env::var("AEGIS_REPLAY_STDIN").as_deref() != Ok("1") {
                return;
            }
            let mut input = std::io::stdin().lock();
            let mut output = std::io::stdout().lock();
            let mut bytes = Vec::new();
            loop {
                let mut size = [0u8; 4];
                input.read_exact(&mut size).unwrap();
                let n = u32::from_le_bytes(size) as usize;
                if n == 0 {
                    break;
                }
                assert!(n <= MAX_BYTES);
                bytes.resize(n, 0);
                input.read_exact(&mut bytes).unwrap();
                let scan = read(Some(&bytes)).unwrap();
                write!(output, "\nAEGIS_FRAME ").unwrap();
                serde_json::to_writer(&mut output, &scan).unwrap();
                writeln!(output).unwrap();
                output.flush().unwrap();
            }
        }

        #[test]
        #[ignore = "opt-in local calibration on a directory of screenshots"]
        fn calibrate_images() {
            let Some(dir) = std::env::var_os("AEGIS_TEST_IMAGE_DIR").filter(|s| !s.is_empty())
            else {
                return;
            };
            let mut written = 0;
            for entry in std::fs::read_dir(dir).unwrap() {
                let entry = entry.unwrap();
                let path = entry.path();
                let ext = path
                    .extension()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if !matches!(ext.as_str(), "jpg" | "jpeg" | "png")
                    || !entry.file_type().unwrap().is_file()
                {
                    continue;
                }
                assert!(
                    entry.metadata().unwrap().len() <= MAX_BYTES as u64,
                    "{} exceeds 24 MiB",
                    path.display()
                );
                let bytes = std::fs::read(&path).unwrap();
                let scan =
                    read(Some(&bytes)).unwrap_or_else(|e| panic!("{}: {}", path.display(), e));
                let output = path.with_extension("json");
                // Use an isolated calibration directory. Never replace an existing
                // JSON file, which could be handwritten labels for this image.
                let writer = std::fs::File::create_new(&output)
                    .unwrap_or_else(|e| panic!("{}: {}", output.display(), e));
                serde_json::to_writer(std::io::BufWriter::new(writer), &scan).unwrap();
                written += 1;
            }
            println!("{written} local calibration files written.");
        }
        #[test]
        #[ignore = "local OCR fixture verification"]
        fn local_ocr() {
            let project = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .parent()
                .unwrap();
            for case in ["vision-shop", "vision-souvenir"] {
                let input = std::fs::read(project.join(format!("scripts/{case}.png"))).unwrap();
                let start = std::time::Instant::now();
                let scan = read(Some(&input)).unwrap();
                println!(
                    "{} x {} {} words in {:?}: {:?}",
                    scan.width,
                    scan.height,
                    scan.words.len(),
                    start.elapsed(),
                    scan.words.iter().map(|w| &w.text).collect::<Vec<_>>()
                );
                assert!(!scan.words.is_empty());
                assert!(scan.preview.starts_with("data:image/jpeg;base64,"));
                let jpeg = STANDARD
                    .decode(scan.preview.split_once(',').unwrap().1)
                    .unwrap();
                let decoded = read(Some(&jpeg)).unwrap();
                assert_eq!((decoded.width, decoded.height), (1400, 788));
                assert!(!decoded.words.is_empty());
                assert!(scan.words.iter().all(|w| w.x >= 0.
                    && w.y >= 0.
                    && w.x + w.w <= scan.width as f32
                    && w.y + w.h <= scan.height as f32));
                std::fs::create_dir_all(project.join(".work")).unwrap();
                std::fs::write(
                    project.join(format!(".work/{case}.json")),
                    serde_json::to_vec(&scan).unwrap(),
                )
                .unwrap();
            }
        }
        #[test]
        fn rejects_absent_window_and_non_game_executable_without_capturing() {
            assert!(matches!(verify_window(HWND::default()),Err(e) if e.message()==NOT_FOCUSED));
            assert!(!named_dota(std::process::id()));
        }
    }
}
