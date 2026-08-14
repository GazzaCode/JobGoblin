const params = new URLSearchParams(location.search);
const scenario = params.get('scenario') || 'happy';
const shell = document.querySelector('#application-shell');
const login = document.querySelector('#login-required');
const captcha = document.querySelector('#captcha-required');

if (scenario === 'login') { shell.classList.add('hidden'); login.classList.remove('hidden'); }
if (scenario === 'captcha') { shell.classList.add('hidden'); captcha.classList.remove('hidden'); }
if (scenario === 'unknown') {
  const field = document.querySelector('#unknown-question');
  field.classList.remove('hidden');
  field.querySelector('input').required = true;
}

const form = document.querySelector('#application-form');
const fieldsets = [...form.querySelectorAll('fieldset[data-step]')];
const progress = [...document.querySelectorAll('#progress li')];
const titles = ['Personal details', 'Work details', 'Documents', 'Role questions', 'Review'];
const back = document.querySelector('#back');
const next = document.querySelector('#next');
const stepNumber = document.querySelector('#step-number');
const stepTitle = document.querySelector('#step-title');
let step = 1;

function record(type) {
  fetch('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, step }) }).catch(() => {});
}

function showStep(value) {
  step = value;
  fieldsets.forEach((fieldset, index) => fieldset.hidden = index !== step - 1);
  progress.forEach((item, index) => { item.classList.toggle('active', index === step - 1); item.classList.toggle('complete', index < step - 1); });
  stepNumber.textContent = String(step); stepTitle.textContent = titles[step - 1];
  back.hidden = step === 1; next.hidden = step === 5;
  document.querySelector('#application-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  record('STEP_OPENED');
}

next.addEventListener('click', () => {
  const current = fieldsets[step - 1];
  const controls = [...current.querySelectorAll('input, select, textarea')].filter(control => !control.disabled);
  if (!controls.every(control => control.reportValidity())) return;
  showStep(Math.min(5, step + 1));
});
back.addEventListener('click', () => showStep(Math.max(1, step - 1)));
form.querySelectorAll('input[type="file"]').forEach(input => input.addEventListener('change', () => {
  const label = document.querySelector(`[data-file-for="${input.name}"]`);
  label.textContent = input.files?.[0]?.name || 'Choose a file'; record(input.name === 'resume' ? 'RESUME_SELECTED' : 'COVER_LETTER_SELECTED');
}));
form.addEventListener('submit', () => record('FINAL_SUBMIT_CLICKED'));
record('APPLICATION_OPENED');
