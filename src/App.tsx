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

const AboutPage = lazy(pageLoaders.about);
const InternshipsPage = lazy(pageLoaders.internships);
const ProjectsPage = lazy(pageLoaders.projects);
const ResearchPage = lazy(pageLoaders.research);
const EducationPage = lazy(pageLoaders.education);
const LeadershipPage = lazy(pageLoaders.leadership);
const CertificationsPage = lazy(pageLoaders.certifications);
const ToolsPage = lazy(pageLoaders.tools);
const ContactPage = lazy(pageLoaders.contact);
const ProjectDetailPage = lazy(pageLoaders.projectDetail);
const DocumentsPage = lazy(pageLoaders.documents);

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
          </main>

          <Footer onNavigate={navigate} />
        </div>
      </div>
  );
}
