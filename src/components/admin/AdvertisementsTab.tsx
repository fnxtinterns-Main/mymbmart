'use client';

import React, { useEffect, useState } from 'react';
import { Megaphone, Trash2, Upload, Calendar, CheckCircle2, AlertCircle, RefreshCw, Store, Search, X } from 'lucide-react';
import type { AdDurationUnit, AdPlacement, AdvertisementItem } from '@/lib/adStore';

interface StoreOption {
  shopId: string;
  shopName: string;
  address?: string;
  status?: string;
}

function getAdsEndpoint(): string {
  if (typeof window !== 'undefined' && window.location.hostname.includes('admin.')) {
    return 'https://mymbmart.com/api/advertisements';
  }
  return '/api/advertisements';
}

function getMerchantsEndpoint(): string {
  if (typeof window !== 'undefined' && window.location.hostname.includes('admin.')) {
    return 'https://mymbmart.com/api/v1/admin/merchants';
  }
  return '/api/v1/admin/merchants';
}

function getPublicStoresEndpoint(): string {
  if (typeof window !== 'undefined' && window.location.hostname.includes('admin.')) {
    return 'https://mymbmart.com/api/stores?radiusKm=50';
  }
  return '/api/stores?radiusKm=50';
}

function getAuthHeaders(): Record<string, string> {
  const token = typeof window !== 'undefined' ? sessionStorage.getItem('mbm_admin_token') : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export const AdvertisementsTab: React.FC = () => {
  const [ads, setAds] = useState<AdvertisementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [storeSearch, setStoreSearch] = useState('');
  const [showStoreDropdown, setShowStoreDropdown] = useState(false);
  const [storeIdInput, setStoreIdInput] = useState('');
  const [selectedStore, setSelectedStore] = useState<StoreOption | null>(null);
  const [durationValue, setDurationValue] = useState('1');
  const [durationUnit, setDurationUnit] = useState<AdDurationUnit>('days');
  const [placement, setPlacement] = useState<AdPlacement>('HERO_BANNER');
  const [imagePreview, setImagePreview] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [updatingStoreAdId, setUpdatingStoreAdId] = useState<string | null>(null);
  const [reviewingAdId, setReviewingAdId] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchAds = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${getAdsEndpoint()}?includeExpired=true`, {
        credentials: 'include',
        headers: getAuthHeaders(),
        cache: 'no-store',
      });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.ads)) {
        setAds(data.ads);
      } else {
        setFeedback({ type: 'error', text: data.message || 'Unable to load advertisements.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to fetch advertisements.' });
    } finally {
      setLoading(false);
    }
  };

  const fetchStores = async () => {
    try {
      const [merchantsRes, publicRes] = await Promise.all([
        fetch(getMerchantsEndpoint(), {
          credentials: 'include',
          headers: getAuthHeaders(),
          cache: 'no-store',
        }).catch(() => null),
        fetch(getPublicStoresEndpoint(), { cache: 'no-store' }).catch(() => null),
      ]);

      const byId = new Map<string, StoreOption>();
      const addOption = (opt: StoreOption) => {
        if (!opt.shopId || !opt.shopName) return;
        const key = opt.shopId.toLowerCase();
        if (!byId.has(key)) byId.set(key, opt);
      };

      if (merchantsRes && merchantsRes.ok) {
        const data = await merchantsRes.json().catch(() => null);
        if (data?.success && Array.isArray(data.accounts)) {
          for (const a of data.accounts) {
            addOption({
              shopId: String(a.shopId || ''),
              shopName: String(a.shopName || ''),
              address: a.address ? String(a.address) : undefined,
              status: a.status ? String(a.status) : undefined,
            });
          }
        }
        if (data?.success && Array.isArray(data.applications)) {
          for (const app of data.applications) {
            if (app?.status === 'APPROVED' && (app?.generatedShopId || app?.id)) {
              addOption({
                shopId: String(app.generatedShopId || app.id),
                shopName: String(app.shopName || ''),
                address: app.address ? String(app.address) : undefined,
                status: 'ACTIVE',
              });
            }
          }
        }
      }

      if (publicRes && publicRes.ok) {
        const pubData = await publicRes.json().catch(() => null);
        if (pubData?.success && Array.isArray(pubData.stores)) {
          for (const st of pubData.stores) {
            addOption({
              shopId: String(st.shopId || ''),
              shopName: String(st.shopName || ''),
              address: st.address ? String(st.address) : undefined,
              status: 'ACTIVE',
            });
          }
        }
      }

      setStores(Array.from(byId.values()));
    } catch {}
  };

  useEffect(() => {
    fetchAds();
    fetchStores();
  }, []);

  const handleSelectStore = (store: StoreOption) => {
    setSelectedStore(store);
    setStoreIdInput(store.shopId);
    setStoreSearch('');
    setShowStoreDropdown(false);
  };

  const handleStoreIdChange = (val: string) => {
    setStoreIdInput(val);
    const trimmed = val.trim().toLowerCase();
    if (!trimmed) {
      setSelectedStore(null);
      return;
    }
    const match = stores.find((s) => s.shopId.toLowerCase() === trimmed) || null;
    setSelectedStore(match);
  };

  const clearSelectedStore = () => {
    setSelectedStore(null);
    setStoreIdInput('');
    setStoreSearch('');
  };

  const filteredStores = stores.filter((s) => {
    const q = storeSearch.trim().toLowerCase();
    if (!q) return true;
    return s.shopName.toLowerCase().includes(q) || s.shopId.toLowerCase().includes(q);
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'Image size must be 5MB or less.' });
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

  const handleUploadAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imagePreview) {
      setFeedback({ type: 'error', text: 'Please select an advertisement picture to upload.' });
      return;
    }

    const fallbackBySearch =
      !selectedStore && storeSearch.trim()
        ? stores.find(
            (s) =>
              s.shopName.toLowerCase() === storeSearch.trim().toLowerCase() ||
              s.shopId.toLowerCase() === storeSearch.trim().toLowerCase()
          ) || null
        : null;
    const resolvedStore = selectedStore || fallbackBySearch;

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(getAdsEndpoint(), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          title: title.trim() || 'Featured Advertisement',
          linkUrl: linkUrl.trim(),
          storeId: resolvedStore?.shopId || storeIdInput.trim(),
          storeName: resolvedStore?.shopName || '',
          imageData: imagePreview,
          durationValue: Math.max(1, Number(durationValue) || 1),
          durationUnit,
          placement,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ type: 'success', text: 'Advertisement uploaded and live on the storefront!' });
        setTitle('');
        setLinkUrl('');
        clearSelectedStore();
        setImagePreview('');
        setDurationValue('1');
        setDurationUnit('days');
        fetchAds();
      } else {
        setFeedback({ type: 'error', text: data.message || 'Failed to upload advertisement.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Upload error.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateAdStore = async (adId: string, shopId: string) => {
    const matched = stores.find((s) => s.shopId === shopId) || null;
    setUpdatingStoreAdId(adId);
    setFeedback(null);
    try {
      const res = await fetch(getAdsEndpoint(), {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          id: adId,
          storeId: matched?.shopId || '',
          storeName: matched?.shopName || '',
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.ad) {
        setAds((prev) => prev.map((a) => (a.id === adId ? data.ad : a)));
        setFeedback({
          type: 'success',
          text: matched
            ? `Connected "${matched.shopName}" to advertisement.`
            : 'Disconnected store from advertisement.',
        });
      } else {
        setFeedback({ type: 'error', text: data.message || 'Failed to update store connection.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Update failed.' });
    } finally {
      setUpdatingStoreAdId(null);
    }
  };

  const handleReviewAd = async (adId: string, action: 'APPROVE' | 'REJECT') => {
    setReviewingAdId(adId);
    setFeedback(null);
    try {
      const res = await fetch(getAdsEndpoint(), {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          id: adId,
          action,
          reason: action === 'REJECT' ? rejectReasons[adId] || '' : undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.ad) {
        setAds((prev) => prev.map((a) => (a.id === adId ? data.ad : a)));
        const mailNote = data.emailSent ? ' Confirmation email sent to partner.' : '';
        setFeedback({
          type: 'success',
          text:
            action === 'APPROVE'
              ? `Advertisement approved and live on storefront!${mailNote}`
              : `Advertisement rejected.${mailNote}`,
        });
      } else {
        setFeedback({ type: 'error', text: data.message || `Failed to ${action.toLowerCase()} advertisement.` });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Review request failed.' });
    } finally {
      setReviewingAdId(null);
    }
  };

  const handleDeleteAd = async (id: string) => {
    setDeletingId(id);
    setFeedback(null);
    try {
      const res = await fetch(`${getAdsEndpoint()}?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setAds((prev) => prev.filter((a) => a.id !== id));
        setFeedback({ type: 'success', text: 'Advertisement removed from storefront.' });
      } else {
        setFeedback({ type: 'error', text: data.message || 'Failed to delete advertisement.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Delete failed.' });
    } finally {
      setDeletingId(null);
    }
  };

  const now = Date.now();
  const approvedAds = ads.filter((a) => a.status === undefined || a.status === 'APPROVED');
  const partnerRequests = ads.filter((a) => a.status === 'PENDING' || a.status === 'REJECTED');
  const pendingCount = ads.filter((a) => a.status === 'PENDING').length;
  const runningCount = approvedAds.filter((a) => new Date(a.expiresAt).getTime() > now).length;

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-r from-[#064E3B] to-emerald-800 rounded-3xl p-6 text-white shadow-lg flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center space-x-2 bg-white/15 px-3 py-1 rounded-full text-xs font-bold mb-2">
            <Megaphone className="w-3.5 h-3.5 text-amber-300" />
            <span>Storefront Advertisement Manager</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black">Homepage Scrolling Advertisements</h2>
          <p className="text-xs sm:text-sm text-emerald-100 mt-1">
            Upload promotional banners with custom duration (Days, Months, or Years). Active ads scroll left-to-right sequentially on the storefront.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {pendingCount > 0 && (
            <div className="bg-amber-400/20 border border-amber-300/40 rounded-2xl px-4 py-3 text-center">
              <div className="text-2xl font-black text-amber-300">{pendingCount}</div>
              <div className="text-[11px] font-bold text-amber-100">Pending Approval</div>
            </div>
          )}
          <div className="bg-white/15 border border-white/20 rounded-2xl px-4 py-3 text-center">
            <div className="text-2xl font-black text-amber-300">{runningCount}</div>
            <div className="text-[11px] font-bold text-emerald-100">Running Ads</div>
          </div>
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

      {/* Partner Advertisement Approval Queue */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center space-x-2">
            <h3 className="text-base font-black text-slate-900">
              Partner Advertisement Requests ({partnerRequests.length})
            </h3>
            {pendingCount > 0 && (
              <span className="bg-amber-500 text-white text-[10px] font-black px-2.5 py-0.5 rounded-full">
                {pendingCount} Pending Approval
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={fetchAds}
            className="inline-flex items-center space-x-1.5 text-xs font-bold text-[#064E3B] bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-xl transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {partnerRequests.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No pending or rejected partner advertisement requests.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {partnerRequests.map((ad) => {
              const isRejected = ad.status === 'REJECTED';
              const isBusy = reviewingAdId === ad.id;
              return (
                <div
                  key={ad.id}
                  className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50 flex flex-col justify-between"
                >
                  <div className="relative h-36 bg-slate-200">
                    <img src={ad.imageUrl} alt={ad.title} className="w-full h-full object-cover" />
                    <span
                      className={`absolute top-2 right-2 px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                        isRejected ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'
                      }`}
                    >
                      {isRejected ? 'Rejected' : 'Pending'}
                    </span>
                    {ad.discount && (
                      <span className="absolute top-2 left-2 bg-[#FF5722] text-white text-[10px] font-black px-2.5 py-0.5 rounded-full">
                        {ad.discount}
                      </span>
                    )}
                  </div>

                  <div className="p-3.5 space-y-2.5">
                    <p className="text-xs font-black text-slate-900 truncate">{ad.title}</p>
                    <div className="text-[11px] text-slate-600 space-y-0.5">
                      {ad.storeId && (
                        <p className="flex items-center space-x-1 text-[#064E3B]">
                          <Store className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            <strong>{ad.storeName || ad.storeId}</strong> ({ad.storeId})
                          </span>
                        </p>
                      )}
                      {ad.partnerEmail && <p className="truncate">Email: {ad.partnerEmail}</p>}
                      <p>
                        Duration: <strong>{ad.durationValue} {ad.durationUnit}</strong>
                      </p>
                      {isRejected && ad.rejectionReason && (
                        <p className="text-rose-700 font-semibold">Reason: {ad.rejectionReason}</p>
                      )}
                    </div>

                    <input
                      type="text"
                      placeholder="Rejection reason (optional)"
                      value={rejectReasons[ad.id] || ''}
                      onChange={(e) =>
                        setRejectReasons((prev) => ({ ...prev, [ad.id]: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-[11px] outline-none focus:ring-2 focus:ring-emerald-500"
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReviewAd(ad.id, 'APPROVE')}
                        className="inline-flex items-center justify-center space-x-1 bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-extrabold py-2 rounded-xl transition cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{isBusy ? '...' : 'Approve'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReviewAd(ad.id, 'REJECT')}
                        className="inline-flex items-center justify-center space-x-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold py-2 rounded-xl transition cursor-pointer disabled:opacity-50"
                      >
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>{isBusy ? '...' : 'Reject'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Upload Form */}
      <form
        onSubmit={handleUploadAd}
        className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-5"
      >
        <h3 className="text-base font-black text-slate-900 flex items-center space-x-2">
          <Upload className="w-4 h-4 text-[#16A34A]" />
          <span>Upload New Banner / Advertisement</span>
        </h3>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-700 mr-1">Display Placement:</span>
          <button
            type="button"
            onClick={() => setPlacement('HERO_BANNER')}
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer ${
              placement === 'HERO_BANNER'
                ? 'bg-[#064E3B] text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Homepage Hero Banner (Full-Width)
          </button>
          <button
            type="button"
            onClick={() => setPlacement('MARQUEE')}
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer ${
              placement === 'MARQUEE'
                ? 'bg-[#064E3B] text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Scrolling Offer Strip
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Advertisement Picture <span className="text-rose-500">*</span>
            </label>
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-emerald-50 file:text-[#064E3B] hover:file:bg-emerald-100 cursor-pointer border border-slate-200 rounded-xl p-1.5"
            />
            {imagePreview && (
              <div className="mt-3 relative h-28 rounded-xl overflow-hidden border border-emerald-200 bg-slate-50">
                <img src={imagePreview} alt="Ad preview" className="w-full h-full object-cover" />
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Ad Title (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g., Festive Mega Sale 20% Off"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Duration <span className="text-rose-500">*</span>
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

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Connect Store (Optional — opens store products on click)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search store name or ID..."
                    value={storeSearch}
                    onFocus={() => setShowStoreDropdown(true)}
                    onBlur={() => setTimeout(() => setShowStoreDropdown(false), 150)}
                    onChange={(e) => {
                      setStoreSearch(e.target.value);
                      setShowStoreDropdown(true);
                    }}
                    className="w-full pl-8 pr-3 py-2.5 rounded-xl border border-slate-200 text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  {showStoreDropdown && filteredStores.length > 0 && (
                    <div className="absolute z-20 mt-1 w-full max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg divide-y divide-slate-100">
                      {filteredStores.slice(0, 10).map((st) => (
                        <button
                          key={st.shopId}
                          type="button"
                          onMouseDown={() => handleSelectStore(st)}
                          className="w-full text-left px-3 py-2 hover:bg-emerald-50 transition cursor-pointer"
                        >
                          <p className="text-xs font-bold text-slate-900 truncate">{st.shopName}</p>
                          <p className="text-[10px] font-mono text-slate-500 truncate">{st.shopId}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <input
                    type="text"
                    placeholder="Or enter Store ID (e.g. MBM-SHP-...)"
                    value={storeIdInput}
                    onChange={(e) => handleStoreIdChange(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-mono font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {selectedStore ? (
                <div className="mt-2 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                  <div className="flex items-center space-x-2 min-w-0">
                    <Store className="w-3.5 h-3.5 text-[#064E3B] shrink-0" />
                    <span className="font-bold text-[#064E3B] truncate">
                      {selectedStore.shopName}
                    </span>
                    <span className="font-mono text-[11px] text-emerald-700 bg-white px-2 py-0.5 rounded-md border border-emerald-200 shrink-0">
                      {selectedStore.shopId}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={clearSelectedStore}
                    className="text-slate-500 hover:text-rose-600 p-0.5 cursor-pointer"
                    aria-label="Clear connected store"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                storeIdInput.trim() !== '' && (
                  <p className="mt-1.5 text-[11px] font-semibold text-amber-700">
                    No matching store found for ID &ldquo;{storeIdInput.trim()}&rdquo;.
                  </p>
                )
              )}
            </div>

            {!selectedStore && !storeIdInput.trim() && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Click Redirect URL (Optional)
                </label>
                <input
                  type="url"
                  placeholder="https://mymbmart.com/shop"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !imagePreview}
            className="inline-flex items-center space-x-2 bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-extrabold px-5 py-2.5 rounded-xl shadow-sm transition cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{submitting ? 'Publishing...' : 'Publish Advertisement'}</span>
          </button>
        </div>
      </form>

      {/* Running Advertisements */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black text-slate-900">
            Running & Scheduled Advertisements ({approvedAds.length})
          </h3>
          <button
            type="button"
            onClick={fetchAds}
            className="inline-flex items-center space-x-1.5 text-xs font-bold text-[#064E3B] bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-xl transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500 py-8 text-center">Loading advertisements...</p>
        ) : approvedAds.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">
            No advertisements live yet. Upload a picture above or approve a partner request.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {approvedAds.map((ad) => {
              const isExpired = new Date(ad.expiresAt).getTime() <= now;
              return (
                <div
                  key={ad.id}
                  className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50 flex flex-col justify-between"
                >
                  <div className="relative h-36 bg-slate-200">
                    <img
                      src={ad.imageUrl}
                      alt={ad.title}
                      className="w-full h-full object-cover"
                    />
                    <span
                      className={`absolute top-2 right-2 px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                        isExpired
                          ? 'bg-rose-600 text-white'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {isExpired ? 'Expired' : 'Running'}
                    </span>
                  </div>

                  <div className="p-3.5 space-y-2">
                    <p className="text-xs font-black text-slate-900 truncate">{ad.title}</p>
                    <div className="text-[11px] text-slate-600 space-y-0.5">
                      {ad.storeId && (
                        <p className="flex items-center space-x-1 text-[#064E3B]">
                          <Store className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            Store: <strong>{ad.storeName || ad.storeId}</strong> ({ad.storeId})
                          </span>
                        </p>
                      )}
                      <p className="flex items-center space-x-1">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        <span>
                          Duration: <strong>{ad.durationValue} {ad.durationUnit}</strong>
                        </span>
                      </p>
                      <p>Expires: {new Date(ad.expiresAt).toLocaleString()}</p>
                    </div>

                    {stores.length > 0 && (
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">
                          Connected Store
                        </label>
                        <select
                          value={ad.storeId || ''}
                          disabled={updatingStoreAdId === ad.id}
                          onChange={(e) => handleUpdateAdStore(ad.id, e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-[11px] font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-50"
                        >
                          <option value="">No store connected</option>
                          {stores.map((st) => (
                            <option key={st.shopId} value={st.shopId}>
                              {st.shopName} ({st.shopId})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={deletingId === ad.id}
                      onClick={() => handleDeleteAd(ad.id)}
                      className="w-full inline-flex items-center justify-center space-x-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold py-2 rounded-xl transition cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{deletingId === ad.id ? 'Removing...' : 'Remove Advertisement'}</span>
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
