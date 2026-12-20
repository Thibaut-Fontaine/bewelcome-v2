import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  createProfileNote,
  deleteProfileNote,
  listProfileNotes,
} from '../../api/client';
import {
  ErrorState,
  FieldError,
  FormAlert,
  FormStatus,
  LoadingState,
  apiErrorMessage,
  controlClass,
  fieldErrorsOf,
  formatDate,
  labelClass,
  pageWideClass,
  primaryButtonClass,
  secondaryButtonClass,
  sectionClass,
} from './ui';

const noteSchema = z.object({
  category: z.string(),
  comment: z
    .string()
    .trim()
    .min(1, { message: 'Note is required.' })
    .max(5000, { message: 'Note must be at most 5000 characters long.' }),
});

type NoteFormValues = z.infer<typeof noteSchema>;

function AddNoteForm({
  username,
  categories,
  onAdded,
}: {
  username: string;
  categories: string[];
  onAdded: () => Promise<void>;
}) {
  const [formError, setFormError] = useState<string | undefined>();
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<NoteFormValues>({
    resolver: zodResolver(noteSchema),
    defaultValues: { category: '', comment: '' },
  });

  const mutation = useMutation({
    mutationFn: (values: NoteFormValues) =>
      createProfileNote(username, {
        category: values.category === '' ? null : values.category,
        comment: values.comment,
      }),
    onSuccess: async () => {
      reset({ category: '', comment: '' });
      setFormError(undefined);
      setStatusMessage('Note added.');
      await onAdded();
    },
    onError: (error) => {
      setStatusMessage(undefined);
      let mapped = false;
      for (const fieldError of fieldErrorsOf(error)) {
        if (fieldError.field === 'comment' || fieldError.field === 'category') {
          setError(fieldError.field, { type: 'server', message: fieldError.message });
          mapped = true;
        }
      }
      if (!mapped) setFormError(apiErrorMessage(error, 'We could not add the note.'));
    },
  });

  return (
    <form
      noValidate
      className={sectionClass}
      onSubmit={handleSubmit((values) => {
        setFormError(undefined);
        setStatusMessage(undefined);
        mutation.mutate(values);
      })}
    >
      <h2 className="font-bw-heading text-lg font-semibold text-bw-ink">Add note</h2>
      <FormAlert message={formError} />
      <FormStatus message={statusMessage} />
      <div>
        <label htmlFor="note-category" className={labelClass}>
          Category
        </label>
        <select id="note-category" {...register('category')} className={controlClass}>
          <option value="">No category</option>
          {categories.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="note-comment" className={labelClass}>
          Note
        </label>
        <textarea
          id="note-comment"
          rows={3}
          {...register('comment')}
          className={controlClass}
          aria-invalid={errors.comment ? 'true' : undefined}
          aria-describedby={errors.comment ? 'note-comment-error' : undefined}
        />
        <FieldError id="note-comment-error" message={errors.comment?.message} />
      </div>
      <button type="submit" className={primaryButtonClass} disabled={mutation.isPending}>
        Add note
      </button>
    </form>
  );
}

export function ProfileNotesPage({ username }: { username: string }) {
  const queryClient = useQueryClient();
  const [deleteError, setDeleteError] = useState<string | undefined>();
  const query = useQuery({
    queryKey: ['member', username, 'notes'],
    queryFn: ({ signal }) => listProfileNotes(username, {}, signal),
  });
  const remove = useMutation({
    mutationFn: (noteId: string) => deleteProfileNote(username, noteId),
    onSuccess: async () => {
      setDeleteError(undefined);
      await queryClient.invalidateQueries({ queryKey: ['member', username, 'notes'] });
    },
    onError: (error) => {
      setDeleteError(apiErrorMessage(error, 'We could not delete the note.'));
    },
  });

  if (query.isPending) return <LoadingState label="Loading notes…" />;
  if (query.isError) {
    return (
      <ErrorState
        message={apiErrorMessage(query.error, 'Could not load notes.')}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const notes = query.data.items;
  const categories = query.data.categories;

  return (
    <div className={pageWideClass}>
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-bw-action">Private</p>
        <h1 className="mt-1 font-bw-heading text-3xl font-bold text-bw-ink">
          Notes about {username}
        </h1>
        <p className="mt-1 text-sm text-bw-muted">
          These notes are private to you. Only you can see them.
        </p>
      </header>

      {deleteError && <FormAlert message={deleteError} />}

      <section className={sectionClass} aria-labelledby="notes-list-heading">
        <h2 id="notes-list-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
          Your notes
        </h2>
        {notes.length === 0 && <p className="text-sm text-bw-muted">No notes yet.</p>}
        {notes.length > 0 && (
          <ul className="space-y-3">
            {notes.map((note) => (
              <li key={note.id} className="rounded-bw-6 border border-bw-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-bw-muted">
                  <span>{note.category ?? 'No category'}</span>
                  <span>{formatDate(note.created_at)}</span>
                </div>
                <p className="mt-2 whitespace-pre-line text-sm text-bw-ink">{note.comment}</p>
                <button
                  type="button"
                  className={`${secondaryButtonClass} mt-2`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(note.id)}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AddNoteForm
        username={username}
        categories={categories}
        onAdded={async () => {
          await queryClient.invalidateQueries({ queryKey: ['member', username, 'notes'] });
        }}
      />
    </div>
  );
}

export default ProfileNotesPage;
