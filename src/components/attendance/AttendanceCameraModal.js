import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Image, StyleSheet, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../toast/toast';

/**
 * Reusable webcam + image upload capture component for Attendance & Face Registration.
 */
export const AttendanceCameraCapture = ({
  multiple = false,
  maxCount = 5,
  currentCount = 0,
  busy = false,
  onCapture,
  autoStart = false,
}) => {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const stopCamera = useCallback(() => {
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) videoRef.current.srcObject = null;
    } catch (e) {}
    setCameraOn(false);
  }, []);

  const startCamera = useCallback(async () => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera requires a browser with camera access. Use Upload Photo instead.');
      return;
    }
    setCameraError('');
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play?.().catch(() => {});
        }
      }, 60);
    } catch (err) {
      setCameraError(err?.message || 'Camera permission denied or unavailable.');
    }
  }, [stopCamera]);

  useEffect(() => {
    if (autoStart) startCamera();
    return () => stopCamera();
  }, [autoStart, startCamera, stopCamera]);

  const snapPhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      toast.warning('Camera is warming up…');
      return;
    }
    if (multiple && currentCount >= maxCount) {
      toast.warning(`Maximum ${maxCount} photos allowed.`);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    onCapture && onCapture(multiple ? [dataUrl] : dataUrl);
  };

  const handleFiles = async (e) => {
    const files = Array.from(e.target?.files || []);
    if (e.target) e.target.value = '';
    if (!files.length) return;
    const allowed = multiple ? files.slice(0, Math.max(0, maxCount - currentCount)) : [files[0]];
    if (!allowed.length) {
      toast.warning(`Maximum ${maxCount} photos allowed.`);
      return;
    }
    try {
      const urls = await Promise.all(
        allowed.map(
          (f) =>
            new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = reject;
              reader.readAsDataURL(f);
            })
        )
      );
      onCapture && onCapture(multiple ? urls : urls[0]);
    } catch (err) {
      toast.error('Could not read selected image');
    }
  };

  return (
    <View style={s.wrap}>
      <View style={s.btnRow}>
        {!cameraOn ? (
          <TouchableOpacity style={s.btnGhost} onPress={startCamera} disabled={busy}>
            <Feather name="video" size={14} color="#0284c7" />
            <Text style={s.btnGhostText}>Start Camera</Text>
          </TouchableOpacity>
        ) : (
          <>
            <TouchableOpacity style={s.btnPrimary} onPress={snapPhoto} disabled={busy}>
              <Feather name="aperture" size={14} color="#ffffff" />
              <Text style={s.btnPrimaryText}>Capture Photo</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.btnGhost} onPress={stopCamera} disabled={busy}>
              <Feather name="video-off" size={14} color="#64748b" />
              <Text style={[s.btnGhostText, { color: '#64748b' }]}>Stop Camera</Text>
            </TouchableOpacity>
          </>
        )}
        {Platform.OS === 'web' ? (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/bmp,image/tiff,image/gif"
              multiple={multiple}
              style={{ display: 'none' }}
              onChange={handleFiles}
            />
            <TouchableOpacity style={s.btnGhost} onPress={() => fileInputRef.current?.click()} disabled={busy}>
              <Feather name="upload" size={14} color="#0284c7" />
              <Text style={s.btnGhostText}>{multiple ? 'Upload Photos' : 'Upload Photo'}</Text>
            </TouchableOpacity>
          </>
        ) : null}
      </View>

      {cameraError ? (
        <View style={s.warnBox}>
          <Feather name="alert-circle" size={14} color="#b45309" />
          <Text style={s.warnText}>{cameraError}</Text>
        </View>
      ) : null}

      {cameraOn && Platform.OS === 'web' ? (
        <View style={s.videoBox}>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={{ width: '100%', maxHeight: 240, objectFit: 'cover', borderRadius: 10, backgroundColor: '#0f172a' }}
          />
        </View>
      ) : null}
    </View>
  );
};

const s = StyleSheet.create({
  wrap: { gap: 10 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 9,
    backgroundColor: '#10b981',
  },
  btnPrimaryText: { fontSize: 12.5, fontWeight: '700', color: '#ffffff' },
  btnGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
  },
  btnGhostText: { fontSize: 12.5, fontWeight: '700', color: '#0284c7' },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 9,
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  warnText: { flex: 1, fontSize: 12, color: '#92400e', fontWeight: '600' },
  videoBox: { borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: '#cbd5e1' },
});
