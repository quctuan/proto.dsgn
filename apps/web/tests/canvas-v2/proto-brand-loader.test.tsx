// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PromptBox } from '../../app/_workbench/prompt-box';
import { ProtoLogoMark, ProtoWordmark } from '../../src/components/ProtoBrand';
import { ProtoLoader } from '../../src/components/ProtoLoader';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { SvgParticles } from '../../src/components/SvgParticles';

afterEach(() => {
  cleanup();
});

describe('Proto.dsgn brand & dark-glass loader', () => {
  it('renders the 6x6 XOR Frames logo mark with 20 lit pixels', () => {
    const { container } = render(<ProtoLogoMark size={24} decorative={false} />);
    const svg = screen.getByRole('img', { name: 'proto.dsgn' });
    expect(svg).toHaveAttribute('viewBox', '0 0 64 64');
    expect(container.querySelectorAll('rect')).toHaveLength(20);
  });

  it('renders the updated proto.dsgn wordmark (proto. + dsgn)', () => {
    const { container } = render(<ProtoWordmark size={20} fontSize={15} />);
    expect(container.textContent).toBe('proto.dsgn');
  });

  it('renders the 4-frame discrete pixel ProtoLoader', () => {
    const { container } = render(<ProtoLoader size={32} label="Building prototype" />);
    const loader = screen.getByRole('status', { name: 'Building prototype' });
    expect(loader).toHaveAttribute('data-paused', 'false');
    expect(container.querySelectorAll('.proto-loader__frame')).toHaveLength(4);
  });

  it('renders ProtoLoadingOverlay on a dark glass surface with fullscreen and panel variants', () => {
    const { rerender } = render(
      <ProtoLoadingOverlay variant="fullscreen" label="Opening your local workspace…" />,
    );
    const overlay = screen.getByTestId('proto-loading-overlay');
    expect(overlay).toHaveAttribute('data-variant', 'fullscreen');
    expect(overlay).toHaveAttribute('role', 'status');
    expect(screen.getByText('Opening your local workspace…')).toBeInTheDocument();
    expect(screen.getByTestId('proto-loader')).toBeInTheDocument();

    rerender(<ProtoLoadingOverlay variant="panel" label="Building React + Tailwind preview…" />);
    expect(screen.getByTestId('proto-loading-overlay')).toHaveAttribute('data-variant', 'panel');
    expect(screen.getByText('Building React + Tailwind preview…')).toBeInTheDocument();
  });

  it('activates BorderBeam gradient around PromptBox on focus and deactivates on blur', () => {
    const { container } = render(<PromptBox placeholder="Describe a change…" />);
    const beam = container.querySelector('[data-beam]');
    const textarea = screen.getByRole('textbox', { name: 'Describe a change…' });
    expect(beam).toBeTruthy();
    expect(beam).not.toHaveAttribute('data-active');

    fireEvent.focus(textarea);
    expect(beam).toHaveAttribute('data-active', '');
    expect(beam).toHaveStyle({ '--beam-strength': '0.72' });
    const beamStyle = container.querySelector('style')?.textContent ?? '';
    expect(beamStyle).toContain('7.2s linear infinite');
    expect(beamStyle).not.toContain('rgb(13, 153, 255)');
    expect(beamStyle).not.toContain('beam-hue-shift');

    fireEvent.blur(textarea);
    expect(beam).not.toHaveAttribute('data-active');
  });

  it('renders interactive SvgParticles canvas for the Proto.dsgn logo symbol', () => {
    render(<SvgParticles />);
    expect(screen.getByTestId('onboarding-svg-particles')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Proto\.dsgn symbol particle field/i })).toBeInTheDocument();
  });
});
