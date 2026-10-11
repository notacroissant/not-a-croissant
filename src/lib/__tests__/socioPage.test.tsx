import { expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ redirect: vi.fn(() => { throw new Error('REDIRECT'); }) }));
vi.mock('next/navigation', () => ({ redirect: mock.redirect }));
import SocioPage from '@/app/socio/page';
import MembershipPage from '@/app/membership/page';
it.each([SocioPage, MembershipPage])('retires the page without preserving private membership tokens', page => {
  mock.redirect.mockClear();
  expect(() => page()).toThrow('REDIRECT');
  expect(mock.redirect).toHaveBeenCalledExactlyOnceWith('/app');
});
