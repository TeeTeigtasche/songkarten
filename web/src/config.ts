/**
 * Diese Werte sind öffentlich sichtbar. Eine Spotify-Client-ID darf hier stehen,
 * ein Client Secret NIEMALS (die App braucht auch keins).
 */
export const config = {
  /** Leer lassen = Spotify-Login ist abgeschaltet, es laufen nur Vorschauen. */
  spotifyClientId: '',
  /** Land für die iTunes-Vorschauen. */
  land: 'DE',
  /** Fertige Liste, die beim Erstellen jedem vorgeschlagen wird. Die Datei liegt in public/vorlagen. */
  vorlage: { id: 'vorlage-christlich', name: 'Christliche Auswahl', datei: 'christliche_auswahl.csv', text: 'Lobpreis, Kirchenlieder und christliche Klassiker von 1529 bis 2026' },
}
