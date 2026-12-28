import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { createClient, type TokenStore } from '../../../packages/api-client/src';

const store: TokenStore = {
  async get() { return JSON.parse((await SecureStore.getItemAsync('tokens')) ?? 'null'); },
  async set(t) {
    if (t) await SecureStore.setItemAsync('tokens', JSON.stringify(t));
    else await SecureStore.deleteItemAsync('tokens');
  },
};

const SERVER = 'https://chapp.taildc4583.ts.net';
export const makeClient = async (onSignedOut: () => void) => createClient(SERVER, store, 'android', onSignedOut);

const url64 = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function createPkce() {
  const verifier = url64(btoa(String.fromCharCode(...Crypto.getRandomBytes(32))));
  const challenge = url64(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier,
    { encoding: Crypto.CryptoEncoding.BASE64 }));
  return { verifier, challenge };
}
