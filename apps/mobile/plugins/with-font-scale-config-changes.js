const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Faz a tela principal do Android tratar sozinha a mudança de tamanho de fonte e de tamanho de
 * exibição (`fontScale` e `density`), como já faz com o tema (`uiMode`). Sem isso, o Android
 * recria a tela e o app volta para a lista, perdendo o rascunho da Nova solicitação.
 */
module.exports = function withFontScaleConfigChanges(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    const main = app?.activity?.find((a) => a.$['android:name'] === '.MainActivity');
    if (main) {
      const current = (main.$['android:configChanges'] ?? '').split('|').filter(Boolean);
      for (const change of ['fontScale', 'density']) {
        if (!current.includes(change)) current.push(change);
      }
      main.$['android:configChanges'] = current.join('|');
    }
    return cfg;
  });
};
