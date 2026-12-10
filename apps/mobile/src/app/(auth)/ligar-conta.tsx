import { CODE_LENGTH, TERMS_VERSION } from '@alocidadao/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { apiErrorCode, apiErrorMessage } from '../../auth/login-flow';
import { useSession } from '../../auth/use-session';
import { api } from '../../lib/api';
import { PrimaryButton, TextButton } from '../../ui/Button';
import { CodeInput } from '../../ui/CodeInput';
import { FormError, FormLayout, FormLink, FormText, FormTitle } from '../../ui/FormLayout';
import { ScreenHeader } from '../../ui/ScreenHeader';

type Params = { challengeId: string; maskedEmail: string; signupToken: string };

/** Erros que pedem recomeçar: o código não se pede de novo aqui, nem o cadastro serve mais. */
const RESTART_CODES = new Set(['code_expired', 'code_locked', 'signup_token_invalid']);

/**
 * E-mail digitado no cadastro é de uma conta do painel sem celular: quem confirma o código
 * enviado a esse e-mail passa a usar a mesma conta no app, entrando pelo celular.
 */
export default function LigarConta() {
  const { challengeId, maskedEmail, signupToken } = useLocalSearchParams<Params>();
  const { signIn } = useSession();
  const [code, setCode] = useState('');
  const [error, setError] = useState<{ code: string | null; message: string } | null>(null);
  const [verifying, setVerifying] = useState(false);

  const confirm = async () => {
    if (code.length !== CODE_LENGTH) return;
    setVerifying(true);
    setError(null);
    try {
      const { session } = await api.linkVerify({
        challengeId,
        code,
        signupToken,
        acceptedTermsVersion: TERMS_VERSION,
      });
      await signIn(session);
    } catch (e) {
      const errorCode = apiErrorCode(e);
      setError({ code: errorCode, message: apiErrorMessage(e) });
      // Código errado: as caixas esvaziam para a pessoa digitar de novo, sem apagar um a um.
      if (errorCode === 'code_invalid') setCode('');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <FormLayout
      header={<ScreenHeader />}
      contentStyle={styles.content}
      footer={
        <PrimaryButton
          label="Confirmar"
          onPress={() => void confirm()}
          disabled={code.length !== CODE_LENGTH}
          loading={verifying}
        />
      }
    >
      <FormTitle title="Você já tem uma conta">
        <FormText>
          Este e-mail já é usado no painel da prefeitura. Enviamos um código para {maskedEmail}.
          Confirme para usar a mesma conta no app.
        </FormText>
      </FormTitle>
      <View style={styles.codeBlock}>
        <CodeInput
          value={code}
          onChange={(value) => {
            setCode(value);
            setError(null);
          }}
          autoFocus
          invalid={error?.code === 'code_invalid'}
        />
        <FormError message={error?.message ?? null} />
        {error?.code && RESTART_CODES.has(error.code) ? (
          <TextButton
            label="Começar de novo"
            onPress={() => router.dismissTo('/(auth)/entrar')}
            style={styles.restart}
          />
        ) : null}
      </View>
      <FormLink label="Usar outro e-mail" onPress={() => router.back()} />
    </FormLayout>
  );
}

const styles = StyleSheet.create({
  content: { gap: 28 },
  codeBlock: { gap: 12 },
  restart: { alignSelf: 'flex-start', paddingHorizontal: 0 },
});
