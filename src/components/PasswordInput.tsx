import { useState, type InputHTMLAttributes } from 'react';
import Icon from './Icon';

/** 目アイコンで表示／非表示を切り替えられるパスワード入力欄。 */
export default function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="password-wrap">
      <input {...props} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="password-toggle"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'パスワードを隠す' : 'パスワードを表示'}
        title={visible ? 'パスワードを隠す' : 'パスワードを表示'}
        tabIndex={-1}
      >
        <Icon name={visible ? 'visibility_off' : 'visibility'} size={18} />
      </button>
    </span>
  );
}
