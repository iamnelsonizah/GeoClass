'use client';

import React, { useState, useEffect } from 'react';

interface SavedProjectMeta {
  id: string;
  title: string;
  description: string;
  created_at: string;
  updated_at: string;
}

interface ProjectShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  aoiCoords: number[][];
  layerState: Record<string, any>;
  onLoadProject: (projectData: any) => void;
}

import { API_BASE as BACKEND_URL } from '@/lib/apiBase';

export default function ProjectShareModal({
  isOpen,
  onClose,
  aoiCoords,
  layerState,
  onLoadProject,
}: ProjectShareModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [projectsList, setProjectsList] = useState<SavedProjectMeta[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Fetch list of saved projects when modal opens
  useEffect(() => {
    if (isOpen) {
      fetchProjects();
      setShareUrl(null);
      setCopied(false);
      setErrorMsg(null);
    }
  }, [isOpen]);

  const fetchProjects = async () => {
    setLoadingList(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/projects`);
      if (res.ok) {
        const data = await res.json();
        setProjectsList(data);
      }
    } catch (e: any) {
      console.warn('Could not fetch saved projects:', e);
    } finally {
      setLoadingList(false);
    }
  };

  // Close on Escape key press (declared before any early return to keep hook order stable)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSaveProject = async () => {
    if (!title.trim()) {
      setErrorMsg('Please enter a project title.');
      return;
    }
    if (!aoiCoords || aoiCoords.length < 3) {
      setErrorMsg('No active Area of Interest delineated to save.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);

    const aoiGeoJSON = {
      type: 'Polygon',
      coordinates: [aoiCoords],
    };

    try {
      const res = await fetch(`${BACKEND_URL}/api/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          aoi_geojson: aoiGeoJSON,
          layer_state: layerState,
        }),
      });

      if (!res.ok) {
        throw new Error(`Server returned ${res.status}`);
      }

      const project = await res.json();
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const permalink = `${origin}/app?project=${project.id}`;
      setShareUrl(permalink);

      if (navigator.clipboard) {
        await navigator.clipboard.writeText(permalink);
        setCopied(true);
        setTimeout(() => setCopied(false), 4000);
      }

      fetchProjects();
    } catch (err: any) {
      setErrorMsg(`Failed to save project: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleLoadSingle = async (projectId: string) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/projects/${projectId}`);
      if (res.ok) {
        const fullProject = await res.json();
        onLoadProject(fullProject);
        onClose();
      }
    } catch (e: any) {
      setErrorMsg(`Failed to load project: ${e.message}`);
    }
  };

  const handleDelete = async (projectId: string) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/projects/${projectId}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setProjectsList((prev) => prev.filter((p) => p.id !== projectId));
      }
    } catch (e: any) {
      console.warn('Could not delete project:', e);
    }
  };

  return (
    <div 
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-[#FFFFFF] border border-[#D9DDD8] rounded-md shadow-lg overflow-hidden flex flex-col font-sans relative z-10 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#F4F5F3] border-b border-[#D9DDD8] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-[#16201B]">
              Cloud Projects & Shareable Permalinks
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-[#5E6963] hover:text-[#16201B] font-mono text-sm px-1.5 py-0.5 rounded hover:bg-[#E9ECE8]"
          >
            ×
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Save Active State Form */}
          <div className="bg-[#FFFFFF] border border-[#D9DDD8] rounded p-4 space-y-3">
            <div className="text-xs font-bold text-[#16201B] border-b border-[#D9DDD8] pb-1.5">
              Save Active Workspace & Create Permalink
            </div>

            <div className="space-y-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#5E6963] mb-1">
                  Project Title *
                </label>
                <input
                  type="text"
                  placeholder="e.g., Serengeti Savanna Migration Sector"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#D9DDD8] rounded text-[#16201B] focus:outline-none focus:border-[#1E5A43]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#5E6963] mb-1">
                  Description / Research Notes
                </label>
                <textarea
                  rows={2}
                  placeholder="Optional context, sensor settings, or study hypotheses..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#D9DDD8] rounded text-[#16201B] focus:outline-none focus:border-[#1E5A43]"
                />
              </div>
            </div>

            {errorMsg && (
              <div className="p-2.5 bg-[#FBEBEA] border border-[#A84E42]/30 rounded text-xs text-[#A84E42]">
                {errorMsg}
              </div>
            )}

            {/* Generated Permalink Box */}
            {shareUrl && (
              <div className="p-3 bg-[#E6EFE9] border border-[#4C6B59]/40 rounded space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold text-[#4C6B59]">
                  <span>Project saved</span>
                  {copied && <span className="font-mono text-[11px]">Link copied</span>}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="w-full px-2 py-1 text-[11px] font-mono bg-white border border-[#D9DDD8] rounded text-[#16201B]"
                  />
                  <button
                    onClick={() => {
                      if (navigator.clipboard) {
                        navigator.clipboard.writeText(shareUrl);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 3000);
                      }
                    }}
                    className="px-2.5 py-1 text-xs bg-[#4C6B59] text-white rounded font-semibold shrink-0 hover:bg-[#5E6D51]"
                  >
                    Copy
                  </button>
                </div>
              </div>
            )}

            <button
              onClick={handleSaveProject}
              disabled={saving}
              className="w-full py-2 bg-[#1E5A43] text-white text-xs font-semibold rounded hover:bg-[#174A37] disabled:opacity-50 transition-colors"
            >
              {saving ? 'Saving Project...' : 'Save & Generate Shareable Permalink'}
            </button>
          </div>

          {/* Saved projects */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#16201B]">
              <span>Saved projects</span>
              <span className="font-mono text-[#5E6963] text-[11px]">{projectsList.length} Saved</span>
            </div>

            {loadingList ? (
              <div className="p-4 text-center text-xs text-[#5E6963] font-mono">
                Loading saved projects...
              </div>
            ) : projectsList.length === 0 ? (
              <div className="p-4 text-center text-xs text-[#5E6963] font-mono bg-[#FFFFFF] border border-[#D9DDD8] rounded">
                No saved projects found. Save your current analysis to access it anytime.
              </div>
            ) : (
              <div className="divide-y divide-[#E1E5E0] border border-[#D9DDD8] rounded overflow-hidden max-h-48 overflow-y-auto">
                {projectsList.map((p) => (
                  <div
                    key={p.id}
                    className="p-2.5 bg-[#FFFFFF] hover:bg-[#F4F5F3] transition-colors flex items-center justify-between text-xs"
                  >
                    <div className="truncate mr-3">
                      <div className="font-bold text-[#16201B] truncate">{p.title}</div>
                      <div className="text-[11.5px] text-[#5E6963] font-mono truncate">
                        {p.id} • {new Date(p.created_at).toLocaleDateString()}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => handleLoadSingle(p.id)}
                        className="px-2 py-1 rounded bg-[#16201B] text-white text-[11px] font-semibold hover:bg-black"
                      >
                        Load
                      </button>
                      <button
                        onClick={() => {
                          const origin = typeof window !== 'undefined' ? window.location.origin : '';
                          const url = `${origin}/app?project=${p.id}`;
                          if (navigator.clipboard) {
                            navigator.clipboard.writeText(url);
                            alert('Permalink copied to clipboard!');
                          }
                        }}
                        className="px-2 py-1 rounded border border-[#D9DDD8] bg-white text-[#5E6963] text-[11px] hover:bg-[#F4F5F3]"
                      >
                        Share
                      </button>
                      <button
                        onClick={() => handleDelete(p.id)}
                        className="px-1.5 py-1 text-[11px] text-[#A84E42] hover:bg-[#FBEBEA] rounded"
                        title="Delete project"
                      >
                        🗑
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
