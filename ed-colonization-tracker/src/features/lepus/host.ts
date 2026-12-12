import { createContext, useContext } from 'react';
import type { LepusHost } from './types';

/**
 * The host, for whatever deep in the page needs to ask it for something (a picture from the lepus-art folder). The
 * page and the pop-up provide it; anything outside them gets null and draws without pictures.
 */
export const HostContext = createContext<LepusHost | null>(null);
export const useHost = (): LepusHost | null => useContext(HostContext);
