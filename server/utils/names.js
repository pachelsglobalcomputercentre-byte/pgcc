// Application forms ask for First name, Middle name (optional) and Surname.
// The joined "First Middle Surname" is still kept as fullName, which every
// list, email, certificate and payment page already uses.
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/* Returns { firstName, middleName, surname, fullName }, or { error }.
   A page opened before the split may still send one fullName box: that
   is accepted as it is. With required: false (an admin edit that leaves
   the name alone) nothing at all is fine and returns {}. */
function nameFrom(b = {}, { required = true } = {}) {
  const firstName = clean(b.firstName, 60), middleName = clean(b.middleName, 60), surname = clean(b.surname, 60);
  if (firstName || middleName || surname) {
    if (!firstName) return { error: 'First name is required.' };
    if (!surname) return { error: 'Surname is required.' };
    return { firstName, middleName, surname, fullName: [firstName, middleName, surname].filter(Boolean).join(' ') };
  }
  const fullName = clean(b.fullName, 180);
  if (fullName) return { fullName };
  return required ? { error: 'First name and surname are required.' } : {};
}

module.exports = { nameFrom };
