'use client';

import React, { useEffect, useState } from 'react';
import {
  Megaphone,
  Upload,
  Calendar,
  Tag,
  Store,
  Pencil,
  CheckCircle2,
  AlertCircle,
  Clock,
  XCircle,
  RefreshCw,
} from 'lucide-react';
import type { AdDurationUnit, AdvertisementItem } from '@/lib/adStore';

interface PartnerInfo {
  shopId: string;
  shopName: string;
  ownerName?: string;
  email?: string;
}

export const PartnerAdvertisementsTab: React.FC<{ partner: PartnerInfo }> = ({ partner }) => {
  const [ads, setAds] = useState<AdvertisementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [storeId, setStoreId] = useState(partner.shopId);
  const [title, setTitle] = useState('');
  const [discount, setDiscount] = useState('');
  const [durationValue, setDurationValue] = useState('1');
  const [durationUnit, setDurationUnit] = useState<AdDurationUnit>('days');
  const [imagePreview, setImagePreview] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchMyAds = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/advertisements?shopId=${encodeURIComponent(partner.shopId)}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.ads)) {
        setAds(data.ads);
      }
    } catch {} finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setStoreId(partner.shopId);
    fetchMyAds();
  }, [partner.shopId]);

  const resetForm = () => {
    setEditingAdId(null);
    setStoreId(partner.shopId);
    setTitle('');
    setDiscount('');
    setDurationValue('1');
    setDurationUnit('days');
    setImagePreview('');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'Poster image must be 5MB or less.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImagePreview(reader.result);
        setFeedback(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleStartEdit = (ad: AdvertisementItem) => {
    setEditingAdId(ad.id);
    setStoreId(ad.storeId || partner.shopId);
    setTitle(ad.title || '');
    setDiscount(ad.discount || '');
    setDurationValue(String(ad.durationValue || 1));
    setDurationUnit(ad.durationUnit || 'days');
    setImagePreview('');
    setFeedback(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAdId && !imagePreview) {
      setFeedback({ type: 'error', text: 'Please upload an advertisement poster.' });
      return;
    }
    if (!storeId.trim()) {
      setFeedback({ type: 'error', text: 'Please enter your Store ID.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const isEdit = Boolean(editingAdId);
      const res = await fetch('/api/advertisements', {
        method: isEdit ? 'PATCH' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(isEdit
            ? { id: editingAdId, action: 'EDIT', submittedBy: 'PARTNER' }
            : { submittedBy: 'PARTNER' }),
          storeId: storeId.trim(),
          storeName: partner.shopName,
          partnerEmail: partner.email || '',
          partnerOwnerName: partner.ownerName || '',
          title: title.trim() || `${partner.shopName} Offer`,
          discount: discount.trim(),
          durationValue: Math.max(1, Number(durationValue) || 1),
          durationUnit,
          ...(imagePreview ? { imageData: imagePreview } : {}),
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: isEdit
            ? 'Advertisement updated and sent for admin approval.'
            : 'Advertisement request submitted! It will go live once approved by Admin.',
        });
        resetForm();
        fetchMyAds();
      } else {
        setFeedback({ type: 'error', text: data.message || 'Failed to submit advertisement.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Submission failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-r from-[#064E3B] to-emerald-800 rounded-3xl p-6 text-white shadow-lg flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center space-x-2 bg-white/15 px-3 py-1 rounded-full text-xs font-bold mb-2">
            <Megaphone className="w-3.5 h-3.5 text-amber-300" />
            <span>Storefront Advertisement Request</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black">Apply for Storefront Advertisement</h2>
          <p className="text-xs sm:text-sm text-emerald-100 mt-1">
            Upload your promotional poster, discount offer, and duration. Once approved by Admin, your ad goes live on MegaBachatMart and you will receive an email confirmation.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl text-xs font-bold flex items-center space-x-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-700 border-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-5"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-black text-slate-900 flex items-center space-x-2">
            <Upload className="w-4 h-4 text-[#16A34A]" />
            <span>{editingAdId ? 'Edit Advertisement Request' : 'New Advertisement Request'}</span>
          </h3>
          {editingAdId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 px-3 py-1.5 rounded-xl cursor-pointer"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Advertisement Poster {editingAdId ? '(Optional — leave blank to keep current)' : <span className="text-rose-500">*</span>}
            </label>
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-emerald-50 file:text-[#064E3B] hover:file:bg-emerald-100 cursor-pointer border border-slate-200 rounded-xl p-1.5"
            />
            {imagePreview && (
              <div className="mt-3 relative h-32 rounded-xl overflow-hidden border border-emerald-200 bg-slate-50">
                <img src={imagePreview} alt="Poster preview" className="w-full h-full object-cover" />
              </div>
            )}
          </div>

          <div className="space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Store ID <span className="text-rose-500">*</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  value={storeId}
                  onChange={(e) => setStoreId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <span className="inline-flex items-center space-x-1 shrink-0 bg-emerald-50 text-[#064E3B] border border-emerald-200 px-3 py-2 rounded-xl text-xs font-bold">
                  <Store className="w-3.5 h-3.5" />
                  <span>{partner.shopName}</span>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Discount / Offer (Optional)
                </label>
                <div className="relative">
                  <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="e.g., 20% OFF or Flat ₹100 Off"
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                    className="w-full pl-8 pr-3 py-2.5 rounded-xl border border-slate-200 text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Ad Title (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g., Weekend Grocery Sale"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Advertisement Duration <span className="text-rose-500">*</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={365}
                  required
                  value={durationValue}
                  onChange={(e) => setDurationValue(e.target.value)}
                  className="w-24 px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <div className="flex items-center gap-1.5" role="group" aria-label="Duration unit">
                  {(['days', 'months', 'years'] as AdDurationUnit[]).map((unit) => (
                    <button
                      key={unit}
                      type="button"
                      onClick={() => setDurationUnit(unit)}
                      className={`px-3 py-2 rounded-xl text-xs font-extrabold capitalize transition cursor-pointer ${
                        durationUnit === unit
                          ? 'bg-[#064E3B] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {unit}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center space-x-2 bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-extrabold px-5 py-2.5 rounded-xl shadow-sm transition cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>
              {submitting
                ? 'Submitting...'
                : editingAdId
                ? 'Save & Resubmit Advertisement'
                : 'Apply for Advertisement'}
            </span>
          </button>
        </div>
      </form>

      {/* Partner's Submitted Advertisements */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black text-slate-900">
            Your Advertisement Requests ({ads.length})
          </h3>
          <button
            type="button"
            onClick={fetchMyAds}
            className="inline-flex items-center space-x-1.5 text-xs font-bold text-[#064E3B] bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-xl transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500 py-8 text-center">Loading your advertisements...</p>
        ) : ads.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">
            You have not applied for any storefront advertisements yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {ads.map((ad) => {
              const status = ad.status || 'APPROVED';
              return (
                <div
                  key={ad.id}
                  className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50 flex flex-col justify-between"
                >
                  <div className="relative h-36 bg-slate-200">
                    <img src={ad.imageUrl} alt={ad.title} width={400} height={144} loading="lazy" className="w-full h-full object-cover" />
                    <span
                      className={`absolute top-2 right-2 px-2.5 py-0.5 rounded-full text-[10px] font-black inline-flex items-center space-x-1 ${
                        status === 'APPROVED'
                          ? 'bg-emerald-600 text-white'
                          : status === 'REJECTED'
                          ? 'bg-rose-600 text-white'
                          : 'bg-amber-500 text-white'
                      }`}
                    >
                      {status === 'APPROVED' ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : status === 'REJECTED' ? (
                        <XCircle className="w-3 h-3" />
                      ) : (
                        <Clock className="w-3 h-3" />
                      )}
                      <span>{status}</span>
                    </span>
                    {ad.discount && (
                      <span className="absolute top-2 left-2 bg-[#FF5722] text-white text-[10px] font-black px-2.5 py-0.5 rounded-full">
                        {ad.discount}
                      </span>
                    )}
                  </div>

                  <div className="p-3.5 space-y-2">
                    <p className="text-xs font-black text-slate-900 truncate">{ad.title}</p>
                    <div className="text-[11px] text-slate-600 space-y-0.5">
                      <p className="flex items-center space-x-1">
                        <Store className="w-3 h-3 text-slate-400" />
                        <span className="font-mono">{ad.storeId}</span>
                      </p>
                      <p className="flex items-center space-x-1">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        <span>
                          Duration: <strong>{ad.durationValue} {ad.durationUnit}</strong>
                        </span>
                      </p>
                      {status === 'REJECTED' && ad.rejectionReason && (
                        <p className="text-rose-700 font-semibold">Reason: {ad.rejectionReason}</p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleStartEdit(ad)}
                      className="w-full inline-flex items-center justify-center space-x-1.5 bg-white hover:bg-emerald-50 text-[#064E3B] border border-emerald-200 text-xs font-extrabold py-2 rounded-xl transition cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit Advertisement</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
