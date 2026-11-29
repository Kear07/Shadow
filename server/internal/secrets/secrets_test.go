package secrets

import "testing"

func TestEncryptDecrypt(t *testing.T) {
	tests := []string{
		"simple-secret",
		"sk-ant-api03-abcdef1234567890",
		"postgres://user:p@ss@host:5432/db",
		"",
	}
	for _, plaintext := range tests {
		t.Run(plaintext, func(t *testing.T) {
			if plaintext == "" {
				enc, err := Encrypt("")
				if err != nil {
					t.Fatalf("Encrypt empty: %v", err)
				}
				if enc != "" {
					t.Errorf("expected empty, got %q", enc)
				}
				return
			}

			enc, err := Encrypt(plaintext)
			if err != nil {
				t.Fatalf("Encrypt: %v", err)
			}
			if enc == plaintext {
				t.Error("encrypted should differ from plaintext")
			}
			if enc[:4] != "ENC:" {
				t.Errorf("expected ENC: prefix, got %q", enc[:4])
			}

			dec, err := Decrypt(enc)
			if err != nil {
				t.Fatalf("Decrypt: %v", err)
			}
			if dec != plaintext {
				t.Errorf("roundtrip failed: got %q, want %q", dec, plaintext)
			}
		})
	}
}

func TestMaybeDecrypt_Plain(t *testing.T) {
	got := MaybeDecrypt("plain-value")
	if got != "plain-value" {
		t.Errorf("expected plain passthrough, got %q", got)
	}
}

func TestMaybeDecrypt_Encrypted(t *testing.T) {
	enc, _ := Encrypt("my-secret")
	got := MaybeDecrypt(enc)
	if got != "my-secret" {
		t.Errorf("expected decrypted value, got %q", got)
	}
}

func TestMaybeDecrypt_InvalidReturnsOriginal(t *testing.T) {
	got := MaybeDecrypt("ENC:not-valid-base64!!!")
	if got != "ENC:not-valid-base64!!!" {
		t.Errorf("expected original value on failure, got %q", got)
	}
}

func TestDecrypt_NoPrefixError(t *testing.T) {
	_, err := Decrypt("no-prefix")
	if err == nil {
		t.Error("expected error for missing ENC: prefix")
	}
}

func TestEncrypt_DifferentNonces(t *testing.T) {
	enc1, _ := Encrypt("same-value")
	enc2, _ := Encrypt("same-value")
	if enc1 == enc2 {
		t.Error("two encryptions should produce different ciphertexts (random nonce)")
	}
}
