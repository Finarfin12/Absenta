export function emailError(value: string) {
  if (!value) return 'Masukkan alamat email.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'Masukkan alamat email yang valid.'
}

export function passwordErrors(password: string, confirmation: string) {
  return {
    password: password.length < 8 ? 'Kata sandi minimal 8 karakter.' : undefined,
    confirmation: confirmation !== password || !confirmation ? 'Ulangi kata sandi yang sama.' : undefined,
  }
}
