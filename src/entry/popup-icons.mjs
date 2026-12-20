const icons = {
    back: '5fcca3b58350e3999db4ef66c944b218e824452a138cfd6283805087d3400be3',
    close: '000913fee26a47030ba049cb247f14440596b9b764fa7fcb1bf990d40fa5447f',
};
const button = document.querySelector('#close, #back');

async function applyIcon(event) {
    if (
        !button ||
        event.source !== parent ||
        event.origin !== 'https://playentry.org' ||
        event.data?.kind !== 'entryroot/popup-icons'
    )
        return;
    const src = event.data.icons?.[button.id];
    if (typeof src !== 'string' || src.length > 2048) return;
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(src));
    const digest = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
    if (digest !== icons[button.id]) return;
    button.style.backgroundImage = `url("${src}")`;
    button.dataset.entryIcon = '';
    window.removeEventListener('message', applyIcon);
}
window.addEventListener('message', applyIcon);
