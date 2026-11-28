import { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Phone,
  PhoneCall,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  X,
  MessageSquare,
  Radio,
} from "lucide-react";
import {
  getActiveCall,
  saveActiveCall,
  answerCall,
  endCall,
  toggleCallMute,
  toggleCallVideo,
  messagingEvents,
  getMessagingSettings,
  syncMessagingSettingsFromDb,
  trackUserPresence,
  sendWebRTCSignal,
  canUserReceiveCalls,
  canUserReceiveMessages,
  type MessagingModuleSettings,
  type CallSession,
  type ChatMessage,
  type WebRTCSignalPayload,
} from "../../services/messagingService";
import { useAuth } from "../../context/AuthContext";

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export default function GlobalCommunicationOverlay() {
  const navigate = useNavigate();
  const { staff, role } = useAuth();
  const currentUserId = staff?.id || "current-user";
  const currentUserRole = (
    role?.key ||
    staff?.user_roles?.key ||
    staff?.assigned_role ||
    "brand_ambassador"
  ).toLowerCase();

  const [settings, setSettings] = useState<MessagingModuleSettings>(() => getMessagingSettings());
  const [activeCall, setActiveCall] = useState<CallSession | null>(() => getActiveCall());
  const [callDuration, setCallDuration] = useState(0);
  const [pushToast, setPushToast] = useState<ChatMessage | null>(null);
  const [hasRemoteVideoTrack, setHasRemoteVideoTrack] = useState(false);

  const callTimerRef = useRef<number | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const peerConnRef = useRef<RTCPeerConnection | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  // Register user presence and hydrate Admin settings from DB on login
  useEffect(() => {
    if (currentUserId && currentUserId !== "current-user") {
      trackUserPresence(currentUserId, staff?.name, currentUserRole);
      void syncMessagingSettingsFromDb();
    }
  }, [currentUserId, staff?.name, currentUserRole]);

  // Sync settings updates
  useEffect(() => {
    const unsub = messagingEvents.on("settings_updated", (s: MessagingModuleSettings) => {
      setSettings(s);
    });
    return () => unsub();
  }, []);

  // Sync active call state & listen to real-time events
  useEffect(() => {
    const unsubCall = messagingEvents.on("call_state_changed", (call: CallSession | null) => {
      // Only handle calls where current user is caller or receiver
      if (
        call &&
        currentUserId !== "current-user" &&
        call.callerId !== currentUserId &&
        call.receiverId !== currentUserId
      ) {
        return;
      }

      if (
        call &&
        call.status === "ringing" &&
        call.receiverId === currentUserId &&
        call.callerId !== currentUserId
      ) {
        const recvCheck = canUserReceiveCalls({ id: currentUserId, roleKey: currentUserRole });
        if (!recvCheck.allowed) {
          endCall(call.id, "declined");
          return;
        }
      }
      setActiveCall(call);
    });

    const unsubPush = messagingEvents.on("push_notification", (msg: ChatMessage) => {
      // Don't toast for self-sent messages or if user cannot receive messages
      if (msg.senderId !== currentUserId) {
        const recvCheck = canUserReceiveMessages({ id: currentUserId, roleKey: currentUserRole });
        if (recvCheck.allowed) {
          setPushToast(msg);
        }
      }
    });

    return () => {
      unsubCall();
      unsubPush();
    };
  }, [currentUserId, currentUserRole]);

  // Live call duration timer & Max Call Duration enforcement
  useEffect(() => {
    if (activeCall && activeCall.status === "connected") {
      callTimerRef.current = window.setInterval(() => {
        setCallDuration((d) => {
          const next = d + 1;
          if (
            settings.maxCallDurationMins &&
            settings.maxCallDurationMins > 0 &&
            next >= settings.maxCallDurationMins * 60
          ) {
            endCall(activeCall.id, "ended");
          }
          return next;
        });
      }, 1000);
    } else {
      setCallDuration(0);
      if (callTimerRef.current) clearInterval(callTimerRef.current);
    }
    return () => {
      if (callTimerRef.current) clearInterval(callTimerRef.current);
    };
  }, [activeCall?.id, activeCall?.status, settings.maxCallDurationMins]);

  // Call ringing timeout (no artificial 2.5s auto-answer; waits for recipient to click Accept)
  useEffect(() => {
    if (!activeCall || activeCall.status !== "ringing") return;
    if (
      activeCall.callerId !== currentUserId &&
      activeCall.receiverId !== currentUserId
    ) {
      return;
    }

    const timeoutMs = (settings.callTimeoutSecs || 30) * 1000;
    const t = window.setTimeout(() => {
      endCall(activeCall.id, "missed");
    }, timeoutMs);

    return () => {
      window.clearTimeout(t);
    };
  }, [
    activeCall?.id,
    activeCall?.status,
    activeCall?.callerId,
    activeCall?.receiverId,
    currentUserId,
    settings.callTimeoutSecs,
  ]);

  // Real WebRTC Audio/Video PeerConnection & MediaStream lifecycle
  useEffect(() => {
    let cancelled = false;

    const cleanupMediaAndPeer = () => {
      if (peerConnRef.current) {
        try {
          peerConnRef.current.close();
        } catch { }
        peerConnRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((tr) => tr.stop());
        localStreamRef.current = null;
      }
      if (remoteStreamRef.current) {
        remoteStreamRef.current.getTracks().forEach((tr) => tr.stop());
        remoteStreamRef.current = null;
      }
      pendingCandidatesRef.current = [];
      setHasRemoteVideoTrack(false);
    };

    if (
      !activeCall ||
      activeCall.status !== "connected" ||
      (activeCall.callerId !== currentUserId && activeCall.receiverId !== currentUserId)
    ) {
      cleanupMediaAndPeer();
      return;
    }

    const callId = activeCall.id;
    const isCaller = activeCall.callerId === currentUserId;
    const partnerId = isCaller ? activeCall.receiverId : activeCall.callerId;
    const wantVideo = activeCall.callType === "video";

    async function setupWebRTC() {
      let localStream: MediaStream | null = null;
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        try {
          localStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: wantVideo,
          });
        } catch {
          // If camera fails on video call, fallback to audio-only stream
          if (wantVideo) {
            try {
              localStream = await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: false,
              });
            } catch { }
          }
        }
      }

      if (cancelled) {
        if (localStream) localStream.getTracks().forEach((tr) => tr.stop());
        return;
      }

      localStreamRef.current = localStream;
      if (localStream) {
        localStream.getAudioTracks().forEach((tr) => {
          tr.enabled = !activeCall?.isMuted;
        });
        localStream.getVideoTracks().forEach((tr) => {
          tr.enabled = Boolean(activeCall?.isVideoEnabled);
        });
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = localStream;
        }
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peerConnRef.current = pc;

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      if (localStream) {
        localStream.getTracks().forEach((track) => {
          pc.addTrack(track, localStream!);
        });
      }

      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => {
          remoteStream.addTrack(track);
          if (track.kind === "video") {
            setHasRemoteVideoTrack(true);
          }
        });
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = remoteStream;
        }
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = remoteStream;
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWebRTCSignal({
            callId,
            senderId: currentUserId,
            targetId: partnerId,
            type: "ice-candidate",
            candidate: event.candidate.toJSON(),
          });
        }
      };

      const createAndSendOffer = async () => {
        if (!peerConnRef.current || peerConnRef.current.signalingState !== "stable") return;
        try {
          const offer = await peerConnRef.current.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: wantVideo,
          });
          await peerConnRef.current.setLocalDescription(offer);
          sendWebRTCSignal({
            callId,
            senderId: currentUserId,
            targetId: partnerId,
            type: "offer",
            sdp: peerConnRef.current.localDescription || offer,
          });
        } catch { }
      };

      if (isCaller) {
        await createAndSendOffer();
      } else {
        // Tell caller that receiver is connected and ready for the WebRTC offer
        sendWebRTCSignal({
          callId,
          senderId: currentUserId,
          targetId: partnerId,
          type: "ready",
        });
      }
    }

    const unsubSignal = messagingEvents.on("webrtc_signal", async (signal: WebRTCSignalPayload) => {
      if (!signal || signal.callId !== callId || signal.targetId !== currentUserId) return;
      const pc = peerConnRef.current;
      if (!pc) return;

      try {
        if (signal.type === "ready" && isCaller) {
          if (pc.signalingState === "stable") {
            const offer = await pc.createOffer({
              offerToReceiveAudio: true,
              offerToReceiveVideo: wantVideo,
            });
            await pc.setLocalDescription(offer);
            sendWebRTCSignal({
              callId,
              senderId: currentUserId,
              targetId: partnerId,
              type: "offer",
              sdp: pc.localDescription || offer,
            });
          }
        } else if (signal.type === "offer" && signal.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          for (const cand of pendingCandidatesRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          }
          pendingCandidatesRef.current = [];
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendWebRTCSignal({
            callId,
            senderId: currentUserId,
            targetId: partnerId,
            type: "answer",
            sdp: pc.localDescription || answer,
          });
        } else if (signal.type === "answer" && signal.sdp) {
          if (pc.signalingState === "have-local-offer") {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            for (const cand of pendingCandidatesRef.current) {
              await pc.addIceCandidate(new RTCIceCandidate(cand));
            }
            pendingCandidatesRef.current = [];
          }
        } else if (signal.type === "ice-candidate" && signal.candidate) {
          if (pc.remoteDescription && pc.remoteDescription.type) {
            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } else {
            pendingCandidatesRef.current.push(signal.candidate);
          }
        }
      } catch { }
    });

    void setupWebRTC();

    return () => {
      cancelled = true;
      unsubSignal();
      cleanupMediaAndPeer();
    };
  }, [activeCall?.id, activeCall?.status, activeCall?.callType, currentUserId]);

  // Sync mute, camera, and speaker toggles with live MediaStream tracks
  useEffect(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !activeCall?.isMuted;
      });
      localStreamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = Boolean(activeCall?.isVideoEnabled);
      });
      if (localVideoRef.current && localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = activeCall?.isSpeakerOn === false;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = activeCall?.isSpeakerOn === false;
    }
  }, [activeCall?.isMuted, activeCall?.isVideoEnabled, activeCall?.isSpeakerOn]);

  // Auto-dismiss push notification toast based on admin settings
  useEffect(() => {
    if (!pushToast) return;
    if (settings.autoDismissToastSecs === 0) return; // Persistent
    const t = window.setTimeout(
      () => setPushToast(null),
      (settings.autoDismissToastSecs || 7) * 1000,
    );
    return () => window.clearTimeout(t);
  }, [pushToast, settings.autoDismissToastSecs]);

  if (!settings.enabled) {
    return null;
  }

  const isMyCall =
    Boolean(activeCall) &&
    (activeCall?.callerId === currentUserId || activeCall?.receiverId === currentUserId);

  const isIncomingForMe =
    isMyCall &&
    activeCall &&
    activeCall.status === "ringing" &&
    activeCall.receiverId === currentUserId &&
    activeCall.callerId !== currentUserId;

  const isOutgoingFromMe =
    isMyCall &&
    activeCall &&
    activeCall.status === "ringing" &&
    activeCall.callerId === currentUserId;

  const isCallConnected = isMyCall && activeCall && activeCall.status === "connected";

  function formatSecs(s: number) {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  return (
    <>
      {/* Hidden audio element for remote WebRTC voice stream */}
      <audio ref={remoteAudioRef} autoPlay playsInline style={{ display: "none" }} />

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* 1. INCOMING CALL MODAL (Teams & WhatsApp Ringing Screen)            */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {isIncomingForMe && activeCall && (
        <div className="comm-call-modal-overlay">
          <div className="comm-call-modal incoming">
            <div className="comm-call-avatar-wrap pulse-ring">
              <div className="comm-call-avatar">
                {activeCall.callerName.slice(0, 2).toUpperCase()}
              </div>
            </div>

            <div className="comm-call-meta">
              <span className="comm-call-badge">
                {activeCall.callType === "video" ? <Video size={13} /> : <Phone size={13} />}
                <span>Incoming {activeCall.callType === "video" ? "Video" : "Voice"} Call</span>
              </span>
              <h2 className="comm-call-name">{activeCall.callerName}</h2>
              <p className="comm-call-role">{activeCall.callerRole}</p>
              <p className="comm-call-subtitle">Pen Edge Field Communications Hub</p>
            </div>

            <div className="comm-call-actions">
              <button
                type="button"
                className="comm-call-btn decline"
                onClick={() => endCall(activeCall.id, "declined")}
                title="Decline Call"
              >
                <PhoneOff size={24} />
                <span>Decline</span>
              </button>

              <button
                type="button"
                className="comm-call-btn accept"
                onClick={() => answerCall(activeCall.id)}
                title="Accept Call"
              >
                <PhoneCall size={24} />
                <span>Accept</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* 2. OUTGOING CALLING MODAL (Ringing Remote Staff)                   */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {isOutgoingFromMe && activeCall && (
        <div className="comm-call-modal-overlay">
          <div className="comm-call-modal outgoing">
            <div className="comm-call-avatar-wrap pulse-ring">
              <div className="comm-call-avatar">
                {activeCall.receiverName.slice(0, 2).toUpperCase()}
              </div>
            </div>

            <div className="comm-call-meta">
              <span className="comm-call-badge">
                <Radio size={13} className="spin-icon" />
                <span>Ringing {activeCall.callType === "video" ? "Video" : "Voice"}…</span>
              </span>
              <h2 className="comm-call-name">{activeCall.receiverName}</h2>
              <p className="comm-call-role">{activeCall.receiverRole}</p>
              <p className="comm-call-subtitle">Waiting for {activeCall.receiverName} to answer…</p>
            </div>

            <div className="comm-call-actions">
              <button
                type="button"
                className="comm-call-btn decline"
                onClick={() => endCall(activeCall.id, "ended")}
                title="Cancel Call"
              >
                <PhoneOff size={24} />
                <span>End Call</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* 3. ACTIVE CONNECTED CALL SCREEN (Glassmorphism Teams/WhatsApp UI)   */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {isCallConnected && activeCall && (
        <div className="comm-call-active-backdrop">
          <div
            className={`comm-call-active-window ${
              activeCall.callType === "video" ? "video-mode" : "audio-mode"
            }`}
          >
            {/* Header info */}
            <div className="comm-call-active-header">
              <div className="comm-call-header-left">
                <span className="comm-call-live-dot" />
                <strong>
                  {activeCall.callerId === currentUserId
                    ? activeCall.receiverName
                    : activeCall.callerName}
                </strong>
                <span className="comm-call-timer">{formatSecs(callDuration)}</span>
              </div>
              <button
                type="button"
                className="comm-call-header-mini-btn"
                onClick={() => navigate("/messages")}
                title="Open Chat In Background"
              >
                <MessageSquare size={16} />
              </button>
            </div>

            {/* Video or Audio Stage */}
            <div className="comm-call-stage">
              {activeCall.callType === "video" && activeCall.isVideoEnabled ? (
                <div className="comm-video-grid">
                  <div className="comm-video-main" style={{ position: "relative", overflow: "hidden" }}>
                    <video
                      ref={remoteVideoRef}
                      autoPlay
                      playsInline
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        position: "absolute",
                        inset: 0,
                        display: hasRemoteVideoTrack ? "block" : "none",
                      }}
                    />
                    {!hasRemoteVideoTrack && (
                      <div className="comm-video-placeholder">
                        <div className="comm-avatar-large">
                          {(activeCall.callerId === currentUserId
                            ? activeCall.receiverName
                            : activeCall.callerName
                          )
                            .slice(0, 2)
                            .toUpperCase()}
                        </div>
                        <span className="comm-video-label">
                          {activeCall.callerId === currentUserId
                            ? activeCall.receiverName
                            : activeCall.callerName}{" "}
                          (Connected Stream)
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="comm-video-pip" style={{ overflow: "hidden", position: "absolute" }}>
                    <video
                      ref={localVideoRef}
                      autoPlay
                      playsInline
                      muted
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        position: "absolute",
                        inset: 0,
                      }}
                    />
                    <div
                      className="comm-video-pip-content"
                      style={{
                        position: "relative",
                        zIndex: 2,
                        background: "rgba(15, 23, 42, 0.55)",
                        padding: "2px 8px",
                        borderRadius: 6,
                      }}
                    >
                      <span style={{ fontSize: 11, color: "#fff", fontWeight: 600 }}>
                        You (Self View)
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="comm-audio-stage">
                  <div className="comm-audio-avatar-halo">
                    <div className="comm-audio-avatar">
                      {(activeCall.callerId === currentUserId
                        ? activeCall.receiverName
                        : activeCall.callerName
                      )
                        .slice(0, 2)
                        .toUpperCase()}
                    </div>
                  </div>
                  <h3 className="comm-audio-title">
                    {activeCall.callerId === currentUserId
                      ? activeCall.receiverName
                      : activeCall.callerName}
                  </h3>
                  <p className="comm-audio-sub">
                    {activeCall.callerId === currentUserId
                      ? activeCall.receiverRole
                      : activeCall.callerRole}
                  </p>

                  {/* Equalizer waveform animation */}
                  <div className="comm-audio-waveform">
                    <span className="bar bar-1" />
                    <span className="bar bar-2" />
                    <span className="bar bar-3" />
                    <span className="bar bar-4" />
                    <span className="bar bar-5" />
                    <span className="bar bar-6" />
                    <span className="bar bar-7" />
                  </div>
                </div>
              )}
            </div>

            {/* In-Call Controls Bar */}
            <div className="comm-call-controls-bar">
              <button
                type="button"
                className={`comm-ctrl-btn ${activeCall.isMuted ? "active-off" : ""}`}
                onClick={() => toggleCallMute(activeCall.id)}
                title={activeCall.isMuted ? "Unmute Microphone" : "Mute Microphone"}
              >
                {activeCall.isMuted ? <MicOff size={20} /> : <Mic size={20} />}
                <span>{activeCall.isMuted ? "Unmute" : "Mute"}</span>
              </button>

              <button
                type="button"
                className={`comm-ctrl-btn ${!activeCall.isVideoEnabled ? "active-off" : ""}`}
                onClick={() => toggleCallVideo(activeCall.id)}
                title={activeCall.isVideoEnabled ? "Turn Camera Off" : "Turn Camera On"}
              >
                {activeCall.isVideoEnabled ? <Video size={20} /> : <VideoOff size={20} />}
                <span>{activeCall.isVideoEnabled ? "Camera" : "Camera Off"}</span>
              </button>

              <button
                type="button"
                className={`comm-ctrl-btn ${!activeCall.isSpeakerOn ? "active-off" : ""}`}
                onClick={() =>
                  saveActiveCall({ ...activeCall, isSpeakerOn: !activeCall.isSpeakerOn }, activeCall)
                }
                title="Toggle Speaker"
              >
                {activeCall.isSpeakerOn ? <Volume2 size={20} /> : <VolumeX size={20} />}
                <span>{activeCall.isSpeakerOn ? "Speaker" : "Muted Out"}</span>
              </button>

              <button
                type="button"
                className="comm-ctrl-btn end-call"
                onClick={() => endCall(activeCall.id, "ended")}
                title="End Call"
              >
                <PhoneOff size={22} />
                <span>End</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* 4. MANAGEMENT PUSH NOTIFICATION TOAST (Top-Right Floating Banner)  */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {pushToast && (
        <div className="comm-push-toast-wrapper">
          <div className={`comm-push-toast ${pushToast.priority}`}>
            <div className="comm-push-toast-header">
              <div className="comm-push-sender-info">
                <span className="comm-push-avatar">
                  {pushToast.senderName.slice(0, 2).toUpperCase()}
                </span>
                <div>
                  <strong>{pushToast.senderName}</strong>
                  <span className="comm-push-role"> · {pushToast.senderRole}</span>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span className={`comm-push-priority-badge ${pushToast.priority}`}>
                  {pushToast.priority === "broadcast" ? "📢 BROADCAST" : "⚡ URGENT NOTICE"}
                </span>
                <button
                  type="button"
                  className="comm-push-close-btn"
                  onClick={() => setPushToast(null)}
                  aria-label="Dismiss toast"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <p className="comm-push-content">{pushToast.content}</p>

            <div className="comm-push-actions">
              <button
                type="button"
                className="comm-push-btn open"
                onClick={() => {
                  setPushToast(null);
                  navigate("/messages");
                }}
              >
                <MessageSquare size={13} />
                <span>Open in Messages Hub</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
