/** The school code is remembered on this device so students type only their Student ID. */
const KEY = "sd.school";
export const rememberedSchool = () => {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
};
export const rememberSchool = (slug: string | undefined) => {
  try {
    if (slug) window.localStorage.setItem(KEY, slug);
  } catch {
    /* storage blocked: the student types the code again */
  }
};
