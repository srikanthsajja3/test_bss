import React, { useRef, useState } from 'react';
import { TouchableOpacity, Text, ActivityIndicator, StyleSheet, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../toast/toast';
import { GsrApi } from '../../services/gsrApi';

/**
 * Uploads 1+ device/box label photos to POST /api/devices/extract-mac,
 * extracts the MAC address (which is the same as the STB number for Pioneer boxes),
 * and calls onExtracted(cleanMac, rawResponse).
 */
export const MacPhotoScanButton = ({ maxLength = 12, disabled = false, onExtracted }) => {
  const inputRef = useRef(null);
  const [scanning, setScanning] = useState(false);

  if (Platform.OS !== 'web') return null;

  const handleFiles = async (e) => {
    const files = Array.from(e.target?.files || []);
    if (e.target) e.target.value = '';
    if (!files.length) return;

    setScanning(true);
    const res = await GsrApi.extractDeviceMac(files);
    setScanning(false);

    if (!res.ok) {
      toast.error(res.data?.detail || res.data?.message || 'Could not detect MAC / STB from photo.');
      return;
    }

    const rawMac = res.data?.mac || res.data?.mac_colon || '';
    const clean = String(rawMac).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, maxLength);
    if (!clean) {
      toast.error('No valid MAC / STB detected in the uploaded image.');
      return;
    }

    const method = res.data?.files?.[0]?.method;
    toast.success(`Detected MAC / STB: ${clean}${method ? ` (${method})` : ''}`);
    if (onExtracted) onExtracted(clean, res.data);
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/bmp,image/tiff,image/gif"
        multiple
        capture="environment"
        style={{ display: 'none' }}
        onChange={handleFiles}
      />
      <TouchableOpacity
        style={[s.btn, (disabled || scanning) && s.btnDisabled]}
        onPress={() => inputRef.current?.click()}
        disabled={disabled || scanning}
        activeOpacity={0.8}
        title="Upload or capture box/device label photo to extract MAC / STB"
      >
        {scanning ? (
          <ActivityIndicator size="small" color="#7c3aed" />
        ) : (
          <Feather name="camera" size={14} color="#7c3aed" />
        )}
        <Text style={s.text}>{scanning ? 'Scanning...' : 'Scan Photo'}</Text>
      </TouchableOpacity>
    </>
  );
};

const s = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#f5f3ff',
    borderWidth: 1,
    borderColor: '#c4b5fd',
  },
  btnDisabled: {
    opacity: 0.5,
  },
  text: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6d28d9',
  },
});
