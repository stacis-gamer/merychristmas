import React, { useEffect, useRef, useState } from "react";

// Must match your Unity export name and Player GameObject name (case-sensitive)
const UNITY_BUILD_NAME = "webgl";
const UNITY_BUILD_DIR = "/unity/Build";
const UNITY_PLAYER_OBJECT = "player";

interface UnityInstance {
  SendMessage: (gameObject: string, methodName: string, value?: string | number) => void;
  Quit: () => Promise<void>;
}

interface HoveredProp {
  id: string;
  label: string;
}

declare global {
  interface Window {
    createUnityInstance?: (
      canvas: HTMLCanvasElement,
      config: Record<string, unknown>,
      onProgress?: (progress: number) => void
    ) => Promise<UnityInstance>;
    onUnityHoverChange?: (id: string, label: string) => void;
    onUnityInteract?: (id: string, label: string) => void;
  }
}

function detectTouchDevice(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(pointer: coarse)").matches ||
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0
  );
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const unityRef = useRef<UnityInstance | null>(null);

  const [loadProgress, setLoadProgress] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // false = Fixed HomeCamera (portrait-friendly home screen), true = Free-Roam Player
  const [isInRoom, setIsInRoom] = useState(false);
  const [isPointerLocked, setIsPointerLocked] = useState(false);

  const [isMobile, setIsMobile] = useState<boolean>(() => detectTouchDevice());
  const [isPortrait, setIsPortrait] = useState<boolean>(
    () => window.innerHeight > window.innerWidth
  );
  const [dismissedRotatePrompt, setDismissedRotatePrompt] = useState(false);

  // Crosshair hover & interaction state from Unity
  const [hoveredProp, setHoveredProp] = useState<HoveredProp | null>(null);
  const [interactToast, setInteractToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Virtual Joystick visual & touch state
  const joystickRef = useRef<HTMLDivElement | null>(null);
  const joystickTouchId = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });

  // Right-side touch-look tracking
  const lookTouchId = useRef<number | null>(null);
  const lastLookPos = useRef({ x: 0, y: 0 });

  // Register Unity -> React hover & interact callbacks
  useEffect(() => {
    window.onUnityHoverChange = (id: string, label: string) => {
      if (!id) {
        setHoveredProp(null);
      } else {
        setHoveredProp({ id, label: label || id });
      }
    };

    window.onUnityInteract = (_id: string, label: string) => {
      setInteractToast(`Interacted with ${label}`);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setInteractToast(null), 2200);
    };

    return () => {
      delete window.onUnityHoverChange;
      delete window.onUnityInteract;
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Track viewport orientation & touch capability
  useEffect(() => {
    const updateViewport = () => {
      const portrait = window.innerHeight > window.innerWidth;
      setIsPortrait(portrait);
      if (!portrait) setDismissedRotatePrompt(false);
      setIsMobile(detectTouchDevice());
    };

    window.addEventListener("resize", updateViewport);
    window.addEventListener("orientationchange", updateViewport);
    return () => {
      window.removeEventListener("resize", updateViewport);
      window.removeEventListener("orientationchange", updateViewport);
    };
  }, []);

  // Prevent touch events from reaching Unity 6 Emscripten TouchHandler on mobile
  useEffect(() => {
    if (!isMobile) return;

    const stopForUnity = (e: TouchEvent) => {
      e.stopPropagation();
    };

    const body = document.body;
    body.addEventListener("touchstart", stopForUnity, { passive: true });
    body.addEventListener("touchmove", stopForUnity, { passive: true });
    body.addEventListener("touchend", stopForUnity, { passive: true });
    body.addEventListener("touchcancel", stopForUnity, { passive: true });

    return () => {
      body.removeEventListener("touchstart", stopForUnity);
      body.removeEventListener("touchmove", stopForUnity);
      body.removeEventListener("touchend", stopForUnity);
      body.removeEventListener("touchcancel", stopForUnity);
    };
  }, [isMobile]);

  // Track desktop Pointer Lock state
  useEffect(() => {
    const onPointerLockChange = () => {
      setIsPointerLocked(document.pointerLockElement === canvasRef.current);
    };

    document.addEventListener("pointerlockchange", onPointerLockChange);
    return () => {
      document.removeEventListener("pointerlockchange", onPointerLockChange);
    };
  }, []);

  // Load Unity 6 WebGL build
  useEffect(() => {
    let cancelled = false;
    const loaderUrl = `${UNITY_BUILD_DIR}/${UNITY_BUILD_NAME}.loader.js`;

    const script = document.createElement("script");
    script.src = loaderUrl;
    script.async = true;

    script.onload = () => {
      if (cancelled || !canvasRef.current || !window.createUnityInstance) return;

      window
        .createUnityInstance(
          canvasRef.current,
          {
            dataUrl: `${UNITY_BUILD_DIR}/${UNITY_BUILD_NAME}.data`,
            frameworkUrl: `${UNITY_BUILD_DIR}/${UNITY_BUILD_NAME}.framework.js`,
            codeUrl: `${UNITY_BUILD_DIR}/${UNITY_BUILD_NAME}.wasm`,
            streamingAssetsUrl: "/unity/StreamingAssets",
            companyName: "StacisStudios",
            productName: "WinterRoom",
            productVersion: "0.2",
            devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
          },
          (progress) => {
            if (!cancelled) setLoadProgress(Math.round(progress * 100));
          }
        )
        .then((instance) => {
          if (cancelled) {
            instance.Quit().catch(() => {});
            return;
          }
          unityRef.current = instance;
          setIsLoaded(true);
        })
        .catch((err) => {
          if (!cancelled) {
            setLoadError(
              err instanceof Error ? err.message : "Failed to initialize Unity WebGL."
            );
          }
        });
    };

    script.onerror = () => {
      if (!cancelled) {
        setLoadError(
          `Could not find ${loaderUrl}. Place your Unity WebGL Build folder inside public/unity/Build/.`
        );
      }
    };

    document.body.appendChild(script);

    return () => {
      cancelled = true;
      if (unityRef.current) {
        unityRef.current.Quit().catch(() => {});
        unityRef.current = null;
      }
      if (script.parentNode) script.parentNode.removeChild(script);
    };
  }, []);

  const requestMobileLandscape = async () => {
    try {
      const rootEl = document.documentElement;
      if (rootEl.requestFullscreen && !document.fullscreenElement) {
        await rootEl.requestFullscreen();
      }
    } catch {
      // Ignored on iOS Safari or non-HTTPS LAN origins
    }

    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      if (orientation?.lock) {
        await orientation.lock("landscape");
      }
    } catch {
      // Fallback rotate prompt handles browsers without orientation.lock
    }
  };

  const releaseMobileOrientation = async () => {
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        unlock?: () => void;
      };
      orientation?.unlock?.();
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if not in fullscreen
    }
  };

  const handleEnterRoom = async () => {
    if (!unityRef.current) return;

    setDismissedRotatePrompt(false);
    if (isMobile) {
      await requestMobileLandscape();
      unityRef.current.SendMessage(UNITY_PLAYER_OBJECT, "OnEnterRoom", "mobile");
    } else {
      canvasRef.current?.requestPointerLock?.();
      unityRef.current.SendMessage(UNITY_PLAYER_OBJECT, "OnEnterRoom", "desktop");
    }

    setIsInRoom(true);
  };

  const handleReturnHome = async () => {
    setIsInRoom(false);
    setHoveredProp(null);
    setKnobOffset({ x: 0, y: 0 });
    joystickTouchId.current = null;
    lookTouchId.current = null;

    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    unityRef.current?.SendMessage(UNITY_PLAYER_OBJECT, "OnReturnHome");

    if (isMobile) {
      await releaseMobileOrientation();
    }
  };

  const handleCanvasClick = () => {
    if (!isInRoom || isMobile) return;
    if (document.pointerLockElement !== canvasRef.current) {
      canvasRef.current?.requestPointerLock?.();
    }
  };

  const handleMobileInteract = (e: React.TouchEvent | React.MouseEvent) => {
    e.stopPropagation();
    unityRef.current?.SendMessage(UNITY_PLAYER_OBJECT, "TriggerInteract");
  };

  // =========================================================================
  // MOBILE VIRTUAL JOYSTICK (LEFT THUMB)
  // =========================================================================
  const MAX_JOYSTICK_RADIUS = 38;

  const updateJoystickFromTouch = (touch: React.Touch) => {
    if (!joystickRef.current) return;
    const rect = joystickRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    let dx = touch.clientX - centerX;
    let dy = touch.clientY - centerY;
    const dist = Math.hypot(dx, dy);

    if (dist > MAX_JOYSTICK_RADIUS) {
      dx = (dx / dist) * MAX_JOYSTICK_RADIUS;
      dy = (dy / dist) * MAX_JOYSTICK_RADIUS;
    }

    setKnobOffset({ x: dx, y: dy });

    const normX = (dx / MAX_JOYSTICK_RADIUS).toFixed(3);
    const normY = (-dy / MAX_JOYSTICK_RADIUS).toFixed(3);
    unityRef.current?.SendMessage(
      UNITY_PLAYER_OBJECT,
      "SetMobileMoveInput",
      `${normX},${normY}`
    );
  };

  const handleJoystickTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (joystickTouchId.current !== null) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    joystickTouchId.current = touch.identifier;
    updateJoystickFromTouch(touch);
  };

  const handleJoystickTouchMove = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (joystickTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === joystickTouchId.current) {
        updateJoystickFromTouch(t);
        break;
      }
    }
  };

  const handleJoystickTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (joystickTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === joystickTouchId.current) {
        joystickTouchId.current = null;
        setKnobOffset({ x: 0, y: 0 });
        unityRef.current?.SendMessage(UNITY_PLAYER_OBJECT, "SetMobileMoveInput", "0,0");
        break;
      }
    }
  };

  // =========================================================================
  // MOBILE TOUCH-DRAG LOOK PAD (RIGHT THUMB)
  // =========================================================================
  const handleLookTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (lookTouchId.current !== null) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    lookTouchId.current = touch.identifier;
    lastLookPos.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleLookTouchMove = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (lookTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === lookTouchId.current) {
        const dx = t.clientX - lastLookPos.current.x;
        const dy = lastLookPos.current.y - t.clientY;
        lastLookPos.current = { x: t.clientX, y: t.clientY };

        unityRef.current?.SendMessage(
          UNITY_PLAYER_OBJECT,
          "AddMobileLookDelta",
          `${dx.toFixed(2)},${dy.toFixed(2)}`
        );
        break;
      }
    }
  };

  const handleLookTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (lookTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === lookTouchId.current) {
        lookTouchId.current = null;
        break;
      }
    }
  };

  // Rotate prompt ONLY appears inside Free-Roam mode (Home screen stays Portrait!)
  const showRotateOverlay = isInRoom && isMobile && isPortrait && !dismissedRotatePrompt;

  return (
    <div
      className="app-shell"
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas
        id="unity-canvas"
        ref={canvasRef}
        tabIndex={-1}
        onClick={handleCanvasClick}
        style={isMobile ? { pointerEvents: "none" } : undefined}
      />

      {/* LIVE HOME SCREEN OVERLAY (Unobstructed Fixed Christmas Tree Camera) */}
      {isLoaded && !isInRoom && (
        <div className="home-overlay">
          <div className="home-header">
            <span className="home-kicker">Holiday 2026</span>
            <h1 className="home-title">Winter Room</h1>
          </div>

          <div className="home-actions">
            <button
              type="button"
              className="primary-btn"
              onClick={handleEnterRoom}
            >
              Enter Room
            </button>
            <p className="home-hint">
              {isMobile
                ? "Opens free-roam in landscape"
                : "Walk around & decorate the tree"}
            </p>
          </div>
        </div>
      )}

      {/* CENTER CROSSHAIR (Only in Free-Roam) */}
      {isInRoom && (
        <div
          className={`crosshair${hoveredProp ? " is-hovering" : ""}`}
          aria-hidden="true"
        />
      )}

      {/* DESKTOP HOVER PROMPT */}
      {isInRoom && !isMobile && hoveredProp && (
        <div className="hover-prompt-desktop">
          <span className="hover-key">Right Click</span>
          <span>{hoveredProp.label}</span>
        </div>
      )}

      {/* INTERACTION FEEDBACK TOAST */}
      {interactToast && <div className="interact-toast">{interactToast}</div>}

      {/* TOP HUD BAR (Only in Free-Roam) */}
      {isInRoom && (
        <div className="hud-top">
          <button
            type="button"
            className="hud-pill hud-btn"
            onClick={handleReturnHome}
          >
            ← Home View
          </button>

          <button
            type="button"
            className="hud-pill hud-btn"
            onClick={() => {
              const nextMobile = !isMobile;
              setIsMobile(nextMobile);
              unityRef.current?.SendMessage(
                UNITY_PLAYER_OBJECT,
                "OnEnterRoom",
                nextMobile ? "mobile" : "desktop"
              );
            }}
          >
            {isMobile ? "Touch Controls" : "WASD · Mouse · RMB"}
          </button>
        </div>
      )}

      {/* DESKTOP POINTER-LOCK RESUME HINT */}
      {isInRoom && !isMobile && !isPointerLocked && (
        <div className="resume-banner">
          Click anywhere to look around · Right-click highlighted objects · Esc for cursor
        </div>
      )}

      {/* MOBILE DUAL-THUMB CONTROLS + INTERACT TOUCH ICON */}
      {isInRoom && isMobile && (
        <div className="mobile-touch-layer">
          <div
            className="look-pad"
            onTouchStart={handleLookTouchStart}
            onTouchMove={handleLookTouchMove}
            onTouchEnd={handleLookTouchEnd}
            onTouchCancel={handleLookTouchEnd}
          />

          <div
            ref={joystickRef}
            className="joystick-zone"
            onTouchStart={handleJoystickTouchStart}
            onTouchMove={handleJoystickTouchMove}
            onTouchEnd={handleJoystickTouchEnd}
            onTouchCancel={handleJoystickTouchEnd}
          >
            <div
              className="joystick-knob"
              style={{
                transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
              }}
            />
          </div>

          {hoveredProp && (
            <div className="mobile-interact-wrap">
              <span className="mobile-interact-label">{hoveredProp.label}</span>
              <button
                type="button"
                className="mobile-interact-btn"
                aria-label={`Interact with ${hoveredProp.label}`}
                onTouchStart={handleMobileInteract}
                onClick={handleMobileInteract}
              >
                <svg
                  width="26"
                  height="26"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2" />
                  <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v6" />
                  <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8" />
                  <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
                </svg>
              </button>
            </div>
          )}
        </div>
      )}

      {/* INITIAL LOADING / ERROR OVERLAY */}
      {!isLoaded && (
        <div className="overlay-backdrop">
          <div className="overlay-card">
            <h1 className="overlay-title">Winter Room</h1>
            {loadError ? (
              <p className="overlay-sub" style={{ color: "#f3a69e" }}>
                {loadError}
              </p>
            ) : (
              <>
                <p className="overlay-sub">Preparing the 3D room ({loadProgress}%)</p>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${loadProgress}%` }}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* MOBILE LANDSCAPE PROMPT (ONLY IN FREE-ROAM) */}
      {showRotateOverlay && (
        <div className="rotate-overlay">
          <div className="overlay-card">
            <div className="rotate-icon" />
            <h2 className="overlay-title">Rotate to Landscape</h2>
            <p className="overlay-sub">
              Turn your phone sideways to explore the room and use the joystick.
            </p>
            <button
              type="button"
              className="primary-btn"
              onClick={requestMobileLandscape}
            >
              Auto-Rotate &amp; Fullscreen
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => setDismissedRotatePrompt(true)}
            >
              Continue in portrait
            </button>
          </div>
        </div>
      )}
    </div>
  );
}