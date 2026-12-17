import React, { useState, useEffect, useRef } from 'react';
import { Sun, Moon, Palette, X, Check, UploadCloud, User, Image, Globe, MapPin, FileText, Save } from 'lucide-react';
import { getInitialTheme, applyTheme, ThemeMode } from '../../../utils/theme';
import { PROFILE_THEMES, ProfileTheme } from '../themes';
import { ProfileCustomStyle } from '../profileStyleTypes';

export interface ProfileMetadataForm {
  name: string;
  about: string;
  profile_image: string;
  cover_image: string;
  website: string;
  location: string;
}

interface ProfileCustomizerDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  style: ProfileCustomStyle;
  onChange: (updated: ProfileCustomStyle) => void;
  initialProfile?: Partial<ProfileMetadataForm>;
  onSaveToBlockchain: (profileData?: ProfileMetadataForm) => Promise<void>;
  onSaveLocalDraft?: (profileData?: ProfileMetadataForm) => void;
  isSaving: boolean;
  saveMessage: { type: 'success' | 'error'; text: string } | null;
}

export const ProfileCustomizerDrawer: React.FC<ProfileCustomizerDrawerProps> = ({
  isOpen,
  onClose,
  style,
  onChange,
  initialProfile,
  onSaveToBlockchain,
  onSaveLocalDraft,
  isSaving,
  saveMessage
}) => {
  const [currentTheme, setCurrentTheme] = useState<ThemeMode>(() => getInitialTheme());
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [activeTab, setActiveTab] = useState<'themes' | 'profile'>('themes');
  
  const [profileForm, setProfileForm] = useState<ProfileMetadataForm>({
    name: initialProfile?.name || '',
    about: initialProfile?.about || '',
    profile_image: initialProfile?.profile_image || '',
    cover_image: initialProfile?.cover_image || '',
    website: initialProfile?.website || '',
    location: initialProfile?.location || ''
  });

  useEffect(() => {
    if (initialProfile) {
      setProfileForm({
        name: initialProfile.name || '',
        about: initialProfile.about || '',
        profile_image: initialProfile.profile_image || '',
        cover_image: initialProfile.cover_image || '',
        website: initialProfile.website || '',
        location: initialProfile.location || ''
      });
    }
  }, [initialProfile?.name, initialProfile?.about, initialProfile?.profile_image,
    initialProfile?.cover_image, initialProfile?.website, initialProfile?.location]);

  useEffect(() => {
    if (!isOpen) return;
    setCurrentTheme(getInitialTheme());
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [isOpen]);

  // Publishing disables the currently focused controls. Keep keyboard focus
  // inside the dialog so Escape and focus wrapping still work during approval.
  useEffect(() => {
    if (isOpen && isSaving) closeRef.current?.focus();
  }, [isOpen, isSaving]);

  const handleToggleTheme = () => {
    const next: ThemeMode = currentTheme === 'dark' ? 'light' : 'dark';
    setCurrentTheme(next);
    applyTheme(next);
  };

  if (!isOpen) return null;

  const applyThemeToProfile = (theme: ProfileTheme) => {
    const baseline = currentTheme === 'dark' ? theme.dark : theme.light;
    onChange({
      ...baseline,
      themeId: theme.id,
      backgroundColor: '',
      cardBackgroundColor: '',
      headerBackgroundColor: '',
      textColor: '',
      textSecondaryColor: '',
      backgroundUrl: ''
    });
  };

  const handleFormChange = (key: keyof ProfileMetadataForm, val: string) => {
    setProfileForm(prev => ({ ...prev, [key]: val }));
  };

  return (
    <div
      className="fixed inset-0 z-[120] overflow-hidden flex justify-end bg-black/50 backdrop-blur-sm animate-in fade-in duration-300"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-studio-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
          if (event.key !== 'Tab') return;
          const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]') || []);
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }}
        className="w-full max-w-lg bg-white dark:bg-slate-900 border-l border-gray-200 dark:border-slate-800 h-full flex flex-col shadow-2xl text-gray-900 dark:text-slate-100 animate-in slide-in-from-right duration-300 ease-out"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="shrink-0 px-3 py-3 sm:px-6 sm:py-5 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between bg-white/90 dark:bg-slate-900/90 backdrop-blur-md sticky top-0 z-10">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-2xl flex items-center justify-center text-white shadow-lg rotate-3 group-hover:rotate-0 transition-transform duration-300"
              style={{ backgroundColor: style.accentColor || '#3b82f6' }}
            >
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <h2 id="profile-studio-title" className="text-lg font-bold text-gray-900 dark:text-white tracking-tight">Profile Studio</h2>
              <p className="hidden sm:block text-[11px] font-bold text-gray-400 uppercase tracking-widest">Your profile, your style</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleTheme}
              className="p-2 rounded-2xl border border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-800 transition-all cursor-pointer flex items-center gap-2 text-xs font-black"
              title={`Switch to ${currentTheme === 'dark' ? 'Light' : 'Dark'} mode preview`}
            >
              {currentTheme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-blue-500" />
              )}
            </button>

            <button
              type="button"
              ref={closeRef}
              aria-label="Close profile studio"
              onClick={onClose}
              className="p-2 rounded-2xl text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="shrink-0 px-3 sm:px-6 pt-3 pb-2 border-b border-gray-100 dark:border-slate-800 flex gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('themes')}
            aria-pressed={activeTab === 'themes'}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all ${
              activeTab === 'themes'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
                : 'text-gray-500 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800'
            }`}
          >
            <Palette className="w-4 h-4" />
            <span>Themes</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            aria-pressed={activeTab === 'profile'}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all ${
              activeTab === 'profile'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
                : 'text-gray-500 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800'
            }`}
          >
            <User className="w-4 h-4" />
            <span>Hive Profile</span>
          </button>
        </div>

        {/* Drawer Body */}
        <div key={activeTab} className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {activeTab === 'themes' ? (
            <>
              <div className="space-y-1">
                <h3 className="text-xs font-black text-gray-400 dark:text-slate-500 uppercase tracking-[0.2em]">
                  Choose Your Identity
                </h3>
                <p className="text-xs font-medium text-gray-500 dark:text-slate-400">
                  Preview a template on your profile, then save a local draft or publish when you are ready.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3" aria-label="Profile templates">
                {PROFILE_THEMES.map((theme) => {
                  const isSelected = style.themeId === theme.id;
                  const colors = currentTheme === 'dark' ? theme.dark : theme.light;
                  const editorial = ['author-essayist', 'journalist-news'].includes(theme.id);
                  const gallery = ['artist-showcase', 'photographer-folio', 'anime-gaming-fan'].includes(theme.id);
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      aria-pressed={isSelected}
                      disabled={isSaving}
                      onClick={() => applyThemeToProfile(theme)}
                      className={`group min-w-0 overflow-hidden rounded-2xl border text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 ${isSelected ? 'border-blue-500 ring-1 ring-blue-500 bg-blue-50/40 dark:bg-blue-950/30' : 'border-slate-200 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-500'}`}
                    >
                      {/* Lightweight illustrations of each template's structure. */}
                      <div aria-hidden="true" className="relative h-24 overflow-hidden border-b border-inherit p-3" style={{ backgroundColor: colors.backgroundColor || '#f8fafc' }}>
                        <div className={`h-6 ${editorial ? 'border-y-2' : 'rounded-md'}`} style={{ backgroundColor: editorial ? 'transparent' : theme.previewColor, borderColor: theme.previewColor, opacity: 0.75 }} />
                        <div className="relative -mt-2 ml-2 h-5 w-5 rounded-full border-2" style={{ borderColor: colors.cardBackgroundColor || '#fff', backgroundColor: theme.previewColor }} />
                        <div className={`mt-2 grid gap-1.5 ${gallery ? 'grid-cols-3' : 'grid-cols-[1fr_2fr]'}`}>
                          {[0, 1, ...(gallery ? [2] : [])].map(i => <div key={i} className="h-7 rounded p-1.5" style={{ backgroundColor: colors.cardBackgroundColor || '#fff' }}><div className="h-1 w-3/4 rounded opacity-40" style={{ backgroundColor: colors.textColor || '#334155' }} /><div className="mt-1 h-1 w-1/2 rounded opacity-20" style={{ backgroundColor: colors.textColor || '#334155' }} /></div>)}
                        </div>
                        {isSelected && <span className="absolute right-2 top-2 rounded-full bg-blue-600 p-1 text-white"><Check className="h-3 w-3" /></span>}
                      </div>
                      <div className="p-3">
                        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{isSelected ? 'Selected' : theme.badge.split(' ').slice(1).join(' ') || 'Template'}</span>
                        <span className="block text-sm font-bold leading-snug text-slate-900 dark:text-white">{theme.name.replace(' (Default)', '')}</span>
                        <span className="mt-1.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">{theme.description}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="space-y-5">
              <div className="space-y-1">
                <h3 className="text-xs font-black text-gray-400 dark:text-slate-500 uppercase tracking-[0.2em]">
                  Edit On-Chain Profile
                </h3>
                <p className="text-xs font-medium text-gray-500 dark:text-slate-400">
                  Update your public Hive metadata (<code className="text-blue-500 font-bold">posting_json_metadata</code>). The selected theme ID will also be linked to your account.
                </p>
              </div>

              {/* Display Name */}
              <div className="space-y-1.5">
                <label htmlFor="profile-edit-name" className="text-xs font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-blue-500" />
                  <span>Display Name</span>
                </label>
                <input
                  type="text"
                  id="profile-edit-name"
                  disabled={isSaving}
                  value={profileForm.name}
                  onChange={(e) => handleFormChange('name', e.target.value)}
                  placeholder="e.g. Satoshi Nakamoto"
                  className="w-full bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>

              {/* About / Bio */}
              <div className="space-y-1.5">
                <label htmlFor="profile-edit-about" className="text-xs font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-blue-500" />
                  <span>About / Bio</span>
                </label>
                <textarea
                  rows={3}
                  id="profile-edit-about"
                  disabled={isSaving}
                  value={profileForm.about}
                  onChange={(e) => handleFormChange('about', e.target.value)}
                  placeholder="Tell the Hive community about yourself..."
                  className="w-full bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-blue-500 transition-colors resize-none"
                />
              </div>

              {/* Profile Avatar Image URL */}
              <div className="space-y-1.5">
                <label htmlFor="profile-edit-profile_image" className="text-xs font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Image className="w-3.5 h-3.5 text-purple-500" />
                  <span>Profile Avatar URL</span>
                </label>
                <input
                  type="url"
                  id="profile-edit-profile_image"
                  disabled={isSaving}
                  value={profileForm.profile_image}
                  onChange={(e) => handleFormChange('profile_image', e.target.value)}
                  placeholder="https://example.com/avatar.jpg"
                  className="w-full bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>

              {/* Cover Banner Image URL */}
              <div className="space-y-1.5">
                <label htmlFor="profile-edit-cover_image" className="text-xs font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Image className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Cover Banner URL</span>
                </label>
                <input
                  type="url"
                  id="profile-edit-cover_image"
                  disabled={isSaving}
                  value={profileForm.cover_image}
                  onChange={(e) => handleFormChange('cover_image', e.target.value)}
                  placeholder="https://example.com/cover.jpg"
                  className="w-full bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>

              {/* Website */}
              <div className="space-y-1.5">
                <label htmlFor="profile-edit-website" className="text-xs font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Website URL</span>
                </label>
                <input
                  type="url"
                  id="profile-edit-website"
                  disabled={isSaving}
                  value={profileForm.website}
                  onChange={(e) => handleFormChange('website', e.target.value)}
                  placeholder="https://mywebsite.com"
                  className="w-full bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>

              {/* Location */}
              <div className="space-y-1.5">
                <label htmlFor="profile-edit-location" className="text-xs font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-rose-500" />
                  <span>Location</span>
                </label>
                <input
                  type="text"
                  id="profile-edit-location"
                  disabled={isSaving}
                  value={profileForm.location}
                  onChange={(e) => handleFormChange('location', e.target.value)}
                  placeholder="e.g. New York, USA"
                  className="w-full bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 p-3 sm:p-6 border-t border-gray-100 dark:border-slate-800 bg-white dark:bg-slate-900 sticky bottom-0 space-y-3">
          <div className="flex items-center gap-3">
            {onSaveLocalDraft && (
              <button
                type="button"
                onClick={() => onSaveLocalDraft(profileForm)}
                disabled={isSaving}
                className="flex-1 disabled:opacity-50 bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-200 py-3.5 rounded-2xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95"
              >
                <Save className="w-4 h-4" />
                <span>Save draft</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onSaveToBlockchain(profileForm)}
              disabled={isSaving}
              className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white py-3.5 rounded-2xl text-xs font-black shadow-xl shadow-blue-600/30 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95"
            >
              {isSaving ? (
                <>
                  <div className="w-4 h-4 border-[2px] border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Publishing…</span>
                </>
              ) : (
                <>
                  <UploadCloud className="w-4 h-4" />
                  <span>Publish to Hive</span>
                </>
              )}
            </button>
          </div>

          <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300 text-center">
            Draft saves the theme on this device only. Publishing requests two approvals: profile, then layout.
          </p>
          
          {saveMessage && (
            <div
              role={saveMessage.type === 'error' ? 'alert' : 'status'}
              className={`max-h-24 overflow-y-auto wrap-anywhere p-3 rounded-2xl text-xs font-bold text-center animate-in slide-in-from-bottom-2 ${
                saveMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-600 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800'
                  : 'bg-rose-50 text-rose-600 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800'
              }`}
            >
              {saveMessage.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
