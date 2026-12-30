import { describe, expect, it } from 'vitest'
import { emailError, passwordErrors } from './validation'

describe('validasi akun', () => {
  it('memerlukan email dan memvalidasi formatnya', () => {
    expect(emailError('')).toBeTruthy()
    expect(emailError('staff@internal')).toBeTruthy()
    expect(emailError('test-abs-staff@example.test')).toBeUndefined()
  })

  it('memerlukan panjang minimal dan konfirmasi yang sama', () => {
    expect(passwordErrors('1234567', '1234567').password).toBeTruthy()
    expect(passwordErrors('12345678', '87654321').confirmation).toBeTruthy()
    expect(passwordErrors('12345678', '12345678')).toEqual({ password: undefined, confirmation: undefined })
  })
})
