import { SignJWT, jwtVerify } from 'jose';
import type { JWTPayload } from '../types';

export const signToken = async (payload: JWTPayload, secret: string): Promise<string> => {
  const secretKey = new TextEncoder().encode(secret);
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secretKey);
};

export const verifyToken = async (token: string, secret: string): Promise<JWTPayload | null> => {
  try {
    const secretKey = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, secretKey);
    return payload as unknown as JWTPayload;
  } catch (err) {
    return null;
  }
};
