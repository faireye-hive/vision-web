export function requestLogin(): void {
  window.dispatchEvent(new CustomEvent('nebulosa:open-login'));
}

export const VOTE_PUBLISHED_EVENT = 'nebulosa:vote-published';
