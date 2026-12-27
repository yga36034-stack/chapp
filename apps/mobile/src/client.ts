import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { createClient, type TokenStore } from '../../../packages/api-client/src';

const store: TokenStore = {
  async get() { return JSON.parse((await SecureStore.getItemAsync('tokens')) ?? 'null'); },
  async set(t) {
    if (t) await SecureStore.setItemAsync('tokens', JSON.stringify(t));
    else await SecureStore.deleteItemAsync('tokens');
  },
};

export const serverUrl = async () =>
  (await SecureStore.getItemAsync('server')) || (Constants.expoConfig?.extra?.apiUrl as string) || 'http://10.0.2.2:4000';
export const setServerUrl = (v: string) => SecureStore.setItemAsync('server', v.trim());
export const makeClient = async (onSignedOut: () => void) => createClient(await serverUrl(), store, 'android', onSignedOut);

const url64 = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function createPkce() {
  const verifier = url64(btoa(String.fromCharCode(...Crypto.getRandomBytes(32))));
  const challenge = url64(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier,
    { encoding: Crypto.CryptoEncoding.BASE64 }));
  return { verifier, challenge };
}
