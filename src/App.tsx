/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, Suspense, lazy } from 'react';
import { useRouter } from './router';
import { applyDocumentMetadata } from './utils/seo';
import { Navigation } from './components/Navigation';
import { Footer } from './components/Footer';
import { AmbientParticles } from './components/AmbientParticles';
import { EditorialHomePage } from './pages/EditorialHomePage';

// The home page ships in the main bundle; every other page is its own small chunk.
// All of them are prefetched once the browser is idle (see App), so moving between
// pages stays instant while the first visit downloads far less JavaScript.
/**
 * After a new deploy, a tab opened earlier still asks for the old page files,
 * which no longer exist. Reload once to pick up the new version instead of
 * showing a broken page; the flag stops a reload loop if something else is wrong.
 */
const RELOAD_FLAG = 'portfolio-chunk-reload';
function withReloadOnStaleChunk<T>(load: () => Promise<T>) {
  return () =>
    load()
      .then((mod) => {
        try { sessionStorage.removeItem(RELOAD_FLAG); } catch { /* storage blocked */ }
        return mod;
      })
      .catch((err) => {
        let reloaded = false;
        try { reloaded = sessionStorage.getItem(RELOAD_FLAG) === '1'; } catch { /* storage blocked */ }
        if (!reloaded) {
          try { sessionStorage.setItem(RELOAD_FLAG, '1'); } catch { /* storage blocked */ }
          window.location.reload();
          return new Promise<T>(() => undefined);
        }
        throw err;
      });
}

// Plain imports (used for background prefetch: a failure there is ignored).
const pageLoaders = {
  about: () => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })),
  internships: () => import('./pages/InternshipsPage').then((m) => ({ default: m.InternshipsPage })),
  projects: () => import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })),
  research: () => import('./pages/ResearchPage').then((m) => ({ default: m.ResearchPage })),
  education: () => import('./pages/EducationPage').then((m) => ({ default: m.EducationPage })),
  leadership: () => import('./pages/LeadershipPage').then((m) => ({ default: m.LeadershipPage })),
  certifications: () => import('./pages/CertificationsPage').then((m) => ({ default: m.CertificationsPage })),
  tools: () => import('./pages/ToolsPage').then((m) => ({ default: m.ToolsPage })),
  contact: () => import('./pages/ContactPage').then((m) => ({ default: m.ContactPage })),
  projectDetail: () => import('./pages/ProjectDetailPage').then((m) => ({ default: m.ProjectDetailPage })),
  documents: () => import('./pages/DocumentsPage').then((m) => ({ default: m.DocumentsPage })),
};

const AboutPage = lazy(withReloadOnStaleChunk(pageLoaders.about));
const InternshipsPage = lazy(withReloadOnStaleChunk(pageLoaders.internships));
const ProjectsPage = lazy(withReloadOnStaleChunk(pageLoaders.projects));
const ResearchPage = lazy(withReloadOnStaleChunk(pageLoaders.research));
const EducationPage = lazy(withReloadOnStaleChunk(pageLoaders.education));
const LeadershipPage = lazy(withReloadOnStaleChunk(pageLoaders.leadership));
const CertificationsPage = lazy(withReloadOnStaleChunk(pageLoaders.certifications));
const ToolsPage = lazy(withReloadOnStaleChunk(pageLoaders.tools));
const ContactPage = lazy(withReloadOnStaleChunk(pageLoaders.contact));
const ProjectDetailPage = lazy(withReloadOnStaleChunk(pageLoaders.projectDetail));
const DocumentsPage = lazy(withReloadOnStaleChunk(pageLoaders.documents));

/** Warm every page chunk in the background once the first view has rendered. */
function prefetchPagesWhenIdle() {
  const run = () => {
    // Documents pulls in Firebase; it is only fetched when that page is opened.
    const { documents: _skip, ...rest } = pageLoaders;
    Object.values(rest).forEach((load) => load().catch(() => undefined));
  };
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 3000 });
  else window.setTimeout(run, 1500);
}

/** Keeps the rest of the site usable if one page's code cannot be loaded. */
class PageLoadBoundary extends React.Component<{ resetKey: string; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="py-12 space-y-4" role="alert">
        <p className="text-lg font-semibold text-zinc-900">This page couldn’t load.</p>
        <p className="text-zinc-600">Please refresh to get the latest version of the site.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
        >
          Refresh
        </button>
      </div>
    );
  }
}

/**
 * Lightweight, zero-layout-shift route skeleton placeholder
 */
const RouteLoadingSkeleton: React.FC = () => (
  <div className="w-full space-y-6 animate-pulse py-8" role="status" aria-label="Loading page content">
    <div className="h-9 bg-zinc-200/80 rounded-md w-2/3 max-w-sm"></div>
    <div className="h-5 bg-zinc-200/60 rounded-md w-full max-w-lg"></div>
    <div className="space-y-4 pt-4">
      <div className="h-28 bg-white/70 border border-zinc-200/60 rounded-xl w-full"></div>
      <div className="h-28 bg-white/70 border border-zinc-200/60 rounded-xl w-full"></div>
    </div>
  </div>
);

export default function App() {
  const { currentPath, navigate } = useRouter();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    applyDocumentMetadata(currentPath);
  }, [currentPath]);

  useEffect(() => {
    if (document.readyState === 'complete') prefetchPagesWhenIdle();
    else window.addEventListener('load', prefetchPagesWhenIdle, { once: true });
  }, []);

  const projectSlug = currentPath.startsWith('/projects/')
    ? currentPath.replace('/projects/', '')
    : null;

  const researchSlug = currentPath.startsWith('/research/')
    ? currentPath.replace('/research/', '')
    : null;

  return (
    <div className="flex flex-col min-h-screen font-sans bg-gradient-to-r from-white to-gray-200 text-zinc-900 selection:bg-zinc-900 selection:text-white">
        {/* Collapsible Left Sidebar */}
        <Navigation
          currentPath={currentPath}
          onNavigate={navigate}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        />

        {/* Main Content Area offset by Sidebar width */}
        <div
          className={`portfolio-shell flex max-w-screen flex-1 flex-col justify-between transition-[margin] duration-200 pt-14 md:pt-0 ${
            sidebarCollapsed ? 'md:ml-[68px]' : 'md:ml-[236px]'
          }`}
        >
          <AmbientParticles />

          <main className="grow px-4 pt-5 pb-8 sm:p-6 lg:px-12 md:py-24 w-full max-w-4xl mx-auto relative z-10">
            {/* Home renders immediately; other pages arrive as prefetched chunks */}
            {currentPath === '/' && (
              <EditorialHomePage onNavigate={navigate} />
            )}
            <PageLoadBoundary resetKey={currentPath}>
            <Suspense fallback={<RouteLoadingSkeleton />}>
            {currentPath === '/projects' && (
              <ProjectsPage onNavigate={navigate} />
            )}
            {currentPath === '/internships' && (
              <InternshipsPage onNavigate={navigate} />
            )}
            {currentPath === '/about' && <AboutPage onNavigate={navigate} />}
            {currentPath === '/education' && (
              <EducationPage onNavigate={navigate} />
            )}
            {currentPath === '/leadership' && (
              <LeadershipPage onNavigate={navigate} />
            )}
            {currentPath === '/certifications' && (
              <CertificationsPage onNavigate={navigate} />
            )}
            {currentPath.startsWith('/research') && (
              <ResearchPage slug={researchSlug} onNavigate={navigate} />
            )}
            {currentPath === '/tools' && <ToolsPage onNavigate={navigate} />}
            {currentPath === '/contact' && (
              <ContactPage onNavigate={navigate} />
            )}
            {projectSlug && (
              <ProjectDetailPage slug={projectSlug} onNavigate={navigate} />
            )}
              {currentPath === '/documents' && (
                <DocumentsPage onNavigate={navigate} />
              )}
            </Suspense>
            </PageLoadBoundary>
          </main>

          <Footer onNavigate={navigate} />
        </div>
      </div>
  );
}
