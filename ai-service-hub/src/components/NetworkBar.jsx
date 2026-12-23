import React from 'react';
import { ArrowUpRight, HeartHandshake } from 'lucide-react';
import { SITE_CONFIG, getSiteUrl } from '../config/siteConfig';

export default function NetworkBar({ activeSite = 'main', variant = 'dark' }) {
  const variantClass =
    variant === 'light'
      ? 'network-bar--light'
      : variant === 'warm'
      ? 'network-bar--warm'
      : '';

  return (
    <>
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      <div className={`network-bar ${variantClass}`} role="region" aria-label="AI Service Hub LLC Network">
        <div className="network-bar__inner">
          <a href={getSiteUrl('main')} className="network-bar__brand">
            <span className="network-bar__dot" aria-hidden="true" />
            <span>{SITE_CONFIG.companyName}</span>
          </a>

          <nav className="network-bar__links" aria-label="AI Service Hub Network">
            <a
              href={getSiteUrl('main')}
              aria-current={activeSite === 'main' ? 'page' : undefined}
              className={`network-bar__link ${activeSite === 'main' ? 'network-bar__link--active' : ''}`}
            >
              <span>Main Hub</span>
            </a>

            <a
              href={getSiteUrl('fonebotz')}
              aria-current={activeSite === 'fonebotz' ? 'page' : undefined}
              className={`network-bar__link ${activeSite === 'fonebotz' ? 'network-bar__link--active' : ''}`}
            >
              <span>FoneBotz</span>
            </a>

            <a
              href={getSiteUrl('legacy')}
              aria-current={activeSite === 'legacy' ? 'page' : undefined}
              className={`network-bar__link ${activeSite === 'legacy' ? 'network-bar__link--active' : ''}`}
            >
              <span>Legacy</span>
            </a>

            <a
              href={SITE_CONFIG.externalLinks.oopsiwon}
              target="_blank"
              rel="noopener noreferrer"
              className="network-bar__link"
            >
              <span>oopsiwon.com</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </a>

            <a href={getSiteUrl('main', '#fund-research')} className="network-bar__link">
              <HeartHandshake size={12} aria-hidden="true" />
              <span>Fund Research</span>
            </a>
          </nav>
        </div>
      </div>
    </>
  );
}
