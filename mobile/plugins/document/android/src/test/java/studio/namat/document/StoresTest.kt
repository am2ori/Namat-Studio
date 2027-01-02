package studio.namat.document

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class StoresTest {
    @get:Rule
    val folder = TemporaryFolder()

    @Test
    fun aStageIsCompleteOnlyWithItsAnnouncedSize() {
        val stages = Stages(folder.newFolder())
        val stage = stages.begin(6)
        stages.append(stage, byteArrayOf(1, 2, 3))
        assertThrows(NamatException::class.java) { stages.complete(stage) }
        stages.append(stage, byteArrayOf(4, 5, 6))

        assertArrayEquals(byteArrayOf(1, 2, 3, 4, 5, 6), stages.complete(stage).readBytes())

        stages.drop(stage)
        assertEquals(Codes.UNKNOWN_STAGE, assertThrows(NamatException::class.java) { stages.complete(stage) }.code)
    }

    @Test
    fun aStageNameCannotLeaveTheFolder() {
        val stages = Stages(folder.newFolder("stages"))
        folder.newFile("secret").writeText("x")

        assertThrows(NamatException::class.java) { stages.complete("../secret") }
        stages.drop("../secret")

        assertTrue(File(folder.root, "secret").exists())
    }

    @Test
    fun moreThanTheStorageHoldsIsRefusedAtTheStart() {
        val error = assertThrows(NamatException::class.java) { Stages(folder.newFolder()).begin(Long.MAX_VALUE / 2) }
        assertEquals(Codes.NO_SPACE, error.code)
    }

    private fun aCopy(content: String) = File(folder.newFolder(), "ref_copy").apply { writeText(content) }

    private fun refusingLinks() = Stages(folder.newFolder(), link = { _, _ -> throw java.io.IOException("refused") })

    @Test
    fun aStageFromACopyHoldsItsContentAfterTheCopyIsGone() {
        for (stages in listOf(Stages(folder.newFolder()), refusingLinks())) {
            val copy = aCopy("the content")

            val stage = stages.from(copy)
            copy.delete()

            assertEquals("the content", stages.complete(stage).readText())
        }
    }

    @Test
    fun nothingIsAppendedToAStageFromACopy() {
        val copy = aCopy("the content")
        val stages = Stages(folder.newFolder())
        val stage = stages.from(copy)

        val error = assertThrows(NamatException::class.java) { stages.append(stage, byteArrayOf(1)) }

        assertEquals(Codes.FAILED, error.code)
        assertEquals("the content", copy.readText())
    }

    /** A link takes no room, so none is asked for; a second writing of the content does. */
    @Test
    fun roomIsAskedForOnlyWhereTheContentIsWrittenAgain() {
        val copy = aCopy("the content")
        val full = { 0L }

        val linked = Stages(folder.newFolder(), free = full)
        linked.complete(linked.from(copy))

        val refused = Stages(folder.newFolder(), link = { _, _ -> throw java.io.IOException("refused") }, free = full)
        val error = assertThrows(NamatException::class.java) { refused.from(copy) }
        assertEquals(Codes.NO_SPACE, error.code)
    }

    @Test
    fun aDraftIsReplacedAsAWholeAndDropped() {
        val drafts = Drafts(folder.newFolder(), free = { Long.MAX_VALUE })
        val file = folder.newFile()
        file.writeText("one")
        drafts.keep("a/b", "{\"n\":1}", file, now = 1)
        file.writeText("two")
        drafts.keep("a/b", "{\"n\":2}", file, now = 2)

        val draft = drafts.all().single()
        assertEquals("a/b", draft.id)
        assertEquals("{\"n\":2}", draft.meta)
        assertEquals("two", draft.data.readText())
        assertEquals(2, draft.data.parentFile!!.list()!!.size)

        drafts.drop(listOf("a/b"))
        assertTrue(drafts.all().isEmpty())
    }

    @Test
    fun aDraftCanChangeWhatIsBesideItWithoutSendingTheContentAgain() {
        val drafts = Drafts(folder.newFolder(), free = { Long.MAX_VALUE })
        assertEquals(Codes.NO_CONTENT, assertThrows(NamatException::class.java) { drafts.keep("a", "1", null) }.code)
        drafts.keep("a", "1", folder.newFile().apply { writeText("content") })
        drafts.keep("a", "2", null)

        val draft = drafts.all().single()
        assertEquals("2", draft.meta)
        assertEquals("content", draft.data.readText())
    }

    @Test
    fun draftsAreRefusedNotDroppedWhenThereIsNoRoom() {
        var free = 1000L
        val drafts = Drafts(folder.newFolder(), mostBytes = 10, leaveFree = 100, free = { free })
        val six = folder.newFile().apply { writeText("123456") }
        drafts.keep("a", "1", six)

        assertEquals(Codes.NO_SPACE, assertThrows(NamatException::class.java) { drafts.keep("b", "1", six) }.code)
        // its own old content does not count against it
        drafts.keep("a", "2", six)
        free = 105
        assertEquals(Codes.NO_SPACE, assertThrows(NamatException::class.java) { drafts.keep("a", "3", six) }.code)

        assertEquals("2", drafts.all().single().meta)
    }

    @Test
    fun aDocumentKeepsItsRefAndTheRegistrySurvives() {
        val file = File(folder.root, "registry.json")
        val first = Registry(file).remember("content://a/1", "a.pdf", lasting = false)
        val again = Registry(file).remember("content://a/1", "b.pdf", lasting = true)

        assertEquals(first.ref, again.ref)
        assertEquals("b.pdf", Registry(file).byRef(first.ref)!!.name)
        assertTrue(Registry(file).byRef(first.ref)!!.lasting)

        Registry(file).remove(first.ref)
        assertNull(Registry(file).byRef(first.ref))
    }

    @Test
    fun givesBackTheOldestPermissionsWhenTheSystemIsNearItsLimit() {
        val known = (1..130).map { Known("r$it", "u$it", "n", true, it.toLong()) }
        val held = known.map { it.uri }

        assertTrue(releasable(held.take(100), known, limit = 128).isEmpty())
        assertEquals((1..18).map { "u$it" }, releasable(held, known, limit = 128))
        // one the app no longer remembers goes first
        assertEquals("gone", releasable(held.take(112) + "gone", known, limit = 128).first())
    }

    private fun document(ref: String) = JSONObject().put("ref", ref).put("copy", "${ref}_1").put("name", "$ref.pdf")

    @Test
    fun whatWaitsIsGivenOnceToAPageAndAgainToTheNextUntilItWasRead() {
        val file = File(folder.root, "waiting.json")
        Waiting(file).add(listOf(document("a")), listOf("broken.pdf"))
        Waiting(file).add(listOf(document("b")))

        val page = Waiting(file)
        val (documents, failed) = page.take()
        assertEquals(listOf("a", "b"), documents.map { it.getString("ref") })
        assertEquals(listOf("broken.pdf"), failed)
        assertTrue(page.take().first.isEmpty())

        page.taken("a_1")
        assertEquals(setOf("b_1"), page.copies())
        // the page died before it read "b": the next one gets it
        assertEquals(listOf("b"), Waiting(file).take().first.map { it.getString("ref") })
        // and one that ended two pages is not offered a third time: the person is told its name
        val (none, told) = Waiting(file).take()
        assertTrue(none.isEmpty())
        assertEquals(listOf("b.pdf"), told)
        assertTrue(Waiting(file).copies().isEmpty())
        assertTrue(Waiting(file).take().second.isEmpty())
    }

    @Test
    fun whatWentToThePageAtOnceIsNotGivenToItAgain() {
        val waiting = Waiting(File(folder.root, "waiting.json"))
        waiting.add(listOf(document("a")))
        waiting.gave(listOf(document("a")))

        assertTrue(waiting.take().first.isEmpty())
        assertEquals(setOf("a_1"), waiting.copies())
    }

    @Test
    fun whatWentToThePageAtOnceAndWasNotReadIsGivenOnceMore() {
        val file = File(folder.root, "waiting.json")
        val first = Waiting(file)
        first.add(listOf(document("a")))
        first.gave(listOf(document("a")))

        assertEquals(1, Waiting(file).take().first.size)
        assertEquals(listOf("a.pdf"), Waiting(file).take().second)
    }

    private val ref = "0aaaaaaa-1111-2222-3333-444444444444"

    @Test
    fun whatWaitsOfADocumentThatWasSavedIntoIsNeverGivenAgain() {
        val file = File(folder.root, "waiting.json")
        val waiting = Waiting(file)
        waiting.add(listOf(document("a"), document("b")))
        waiting.gave(listOf(document("a"), document("b")))

        // given, no receipt yet, and saved into before the page ended
        waiting.savedInto("a")

        val next = Waiting(file)
        next.newPage()
        assertEquals(listOf("b_1"), next.take().first.map { it.getString("copy") })
        assertEquals(setOf("b_1"), next.copies())
    }

    private fun copies(waiting: Waiting = Waiting(File(folder.root, "waiting.json")), free: Long = Long.MAX_VALUE) =
        Copies(File(folder.root, "copies"), waiting, leaveFree = 100, free = { free })

    /** A copy as the plugin writes it, with the address the page is given. */
    private fun Copies.make(n: Int, content: String = "content $n"): Pair<File, String> {
        val name = "${ref}_${ref.dropLast(1)}$n"
        write(name, content.byteInputStream(), null)
        val file = File(this.folder, name)
        return file to "https://localhost/_capacitor_file_${file.absolutePath}"
    }

    private fun arrived(file: File) = JSONObject().put("ref", ref).put("copy", file.name).put("name", "a.pdf")

    @Test
    fun releaseTakesThatOneCopyAndNoOtherOfTheSameDocument() {
        val copies = copies()
        val (first, firstUrl) = copies.make(1)
        val (second, _) = copies.make(2)

        copies.release(copies.named(firstUrl)!!)

        assertTrue(!first.exists() && second.exists())
    }

    @Test
    fun aCopyReleasedBeforeItsReceiptGoesWithTheReceipt() {
        val waiting = Waiting(File(folder.root, "waiting.json"))
        val copies = copies(waiting)
        val (copy, _) = copies.make(1)
        waiting.add(listOf(arrived(copy)))
        waiting.gave(listOf(arrived(copy)))

        copies.release(copy)
        assertTrue("the page may end before it says it has read it", copy.exists())
        // the next page is offered it again, and it is that page's to release
        val next = Waiting(File(folder.root, "waiting.json"))
        assertEquals(1, next.take().first.size)
        copies(next).received(copy)
        assertTrue(copy.exists())
    }

    @Test
    fun theReceiptIsForOneCopy() {
        val waiting = Waiting(File(folder.root, "waiting.json"))
        val copies = copies(waiting)
        val (first, _) = copies.make(1)
        val (second, _) = copies.make(2)
        waiting.add(listOf(arrived(first), arrived(second)))
        copies.release(second)

        copies.received(first)
        assertTrue(first.exists() && second.exists())
        assertEquals(setOf(second.name), waiting.copies())
        copies.received(second)
        assertTrue(first.exists() && !second.exists())
        assertTrue(waiting.copies().isEmpty())
    }

    @Test
    fun onlyTheNameOfACopyInTheFolderIsTakenFromAnAddress() {
        val copies = copies()
        val (copy, url) = copies.make(1)
        val picture = File(copies.folder, "${ref}_picture").apply { writeText("x") }
        folder.newFile("secret")
        File(copies.folder, "plain").writeText("x")

        assertEquals(copy, copies.named(url))
        assertEquals(picture, copies.named("https://localhost/_capacitor_file_/anywhere/${picture.name}"))
        for (bad in listOf(
            "", "$url/", "$url/..", "https://localhost/x/..", "https://localhost/x/%2E%2E",
            "https://localhost/x/..%2Fsecret", "https://localhost/x/copies%2F${copy.name}",
            "https://localhost/x/..%5Csecret", "https://localhost/x/secret", "https://localhost/x/plain",
            "$url.part", "$url?x=1", "https://localhost/x/%", "https://localhost/x/${ref}_${ref}"
        )) {
            assertNull(bad, copies.named(bad))
        }
        assertTrue(File(folder.root, "secret").exists() && copy.exists())
    }

    @Test
    fun aNewPageKeepsOnlyWhatAwaitsItsReceipt() {
        val waiting = Waiting(File(folder.root, "waiting.json"))
        val copies = copies(waiting)
        val (open, _) = copies.make(1)
        val (arrivedUnread, _) = copies.make(2)
        val (releasedUnread, _) = copies.make(3)
        waiting.add(listOf(arrived(arrivedUnread), arrived(releasedUnread)))
        waiting.gave(listOf(arrived(arrivedUnread), arrived(releasedUnread)))
        copies.release(releasedUnread)

        copies.newPage()

        assertTrue(!open.exists() && arrivedUnread.exists() && releasedUnread.exists())
        assertEquals(2, waiting.take().first.size)
    }

    @Test
    fun noCopyIsBegunAtTheCostOfTheReserve() {
        val copies = copies(free = 120)
        val full = assertThrows(NamatException::class.java) {
            copies.write("${ref}_picture", "0123456789012345678901".byteInputStream(), declared = 22)
        }
        assertEquals(Codes.NO_SPACE, full.code)
        assertNull(File(folder.root, "copies").list()?.firstOrNull())
        // what was just saved is shown whatever is left
        copies.write("${ref}_picture", "0123456789012345678901".byteInputStream(), 22, guarded = false)
        assertEquals(1, File(folder.root, "copies").list()!!.size)
    }

    @Test
    fun aSourceThatSaysNoSizeIsStoppedWhenTheRoomRunsOut() {
        var free = 10_000_000L
        val copies = Copies(File(folder.root, "copies"), Waiting(File(folder.root, "waiting.json")), 100) { free }
        val endless = object : java.io.InputStream() {
            override fun read() = 0
            override fun read(bytes: ByteArray) = bytes.size.also { free -= it }
        }

        val full = assertThrows(NamatException::class.java) { copies.write("${ref}_picture", endless, null) }
        assertEquals(Codes.NO_SPACE, full.code)
        assertTrue(File(folder.root, "copies").list()!!.isEmpty())
    }

    @Test
    fun keptTextsAreReplacedRemovedAndLimited() {
        val kept = Kept(File(folder.root, "kept"))
        assertNull(kept.get("signature/1"))
        kept.put("signature/1", "one")
        kept.put("signature/1", "توقيع")
        assertEquals("توقيع", Kept(File(folder.root, "kept")).get("signature/1"))
        assertThrows(NamatException::class.java) { kept.put("big", "x".repeat(1024 * 1024 + 1)) }

        kept.put("signature/1", null)
        kept.put("never there", null)
        assertNull(kept.get("signature/1"))
    }

    @Test
    fun namesAreMadeSafeForTheFileSystem() {
        assertEquals("_etc_passwd", safeName("../etc/passwd"))
        assertEquals("document.pdf", safeName("..."))
        val long = safeName("ملف".repeat(80) + ".pdf")
        assertTrue(long.toByteArray().size <= 200)
        assertTrue(long.endsWith(".pdf"))
    }

    @Test
    fun aDocumentIsSaidToBeComingBeforeItIsRead() {
        val order = mutableListOf<String>()

        val answer = Coming().announced({ "a.pdf" }, { order.add("coming $it") }) {
            order.add("read")
            "answer"
        }

        assertEquals(listOf("coming a.pdf", "read"), order)
        assertEquals("answer", answer)
    }

    @Test
    fun aDocumentWhoseNameIsSlowOrFailsIsSaidToBeComingWithoutOne() {
        val never = java.util.concurrent.CountDownLatch(1)
        val said = mutableListOf<String>()
        val coming = Coming(patienceMillis = 50)

        coming.announced({ never.await(); "late.pdf" }, { said.add(it) }) {}
        coming.announced({ throw SecurityException("refused") }, { said.add(it) }) {}

        assertEquals(listOf("", ""), said)
    }


    @Test
    fun aPieceAsBytesGoesIntoTheStageItNames() {
        val stages = Stages(folder.newFolder())
        val stage = stages.begin(3)

        val answer = stages.appendMessage((stage + "abc").toByteArray())

        assertEquals(stage to "", answer)
        assertEquals("abc", stages.complete(stage).readText())
        assertEquals("as bytes", stages.way(stage))
    }

    /** Not a name, not a stage of this run, and one made from a copy: nothing is written. */
    @Test
    fun aPieceAsBytesGoesIntoNothingElse() {
        val own = folder.newFolder()
        val stages = Stages(own)
        val left = java.util.UUID.randomUUID().toString()
        File(own, left).writeText("")
        val copy = aCopy("the content")
        val fromCopy = stages.from(copy)

        assertEquals(Codes.UNKNOWN_STAGE, stages.appendMessage("short".toByteArray()).second)
        assertEquals(Codes.UNKNOWN_STAGE, stages.appendMessage((left + "abc").toByteArray()).second)
        assertEquals(Codes.FAILED, stages.appendMessage((fromCopy + "abc").toByteArray()).second)
        assertEquals("", File(own, left).readText())
        assertEquals("the content", copy.readText())
    }


    /** The plugin of an ended page and the new one work through the same objects and the same threads. */
    @Test
    fun whatOnePluginWritesTheOtherDoesNotWriteOver() {
        val own = folder.newFolder("own")
        val old = Stores.of(own, folder.newFolder("cache"))
        val new = Stores.of(own, folder.root)

        new.registry.remember("content://b", "b.pdf", true)
        old.registry.remember("content://a", "a.pdf", true)

        val onDisk = Registry(File(own, "documents.json")).all().map { it.name }.sorted()
        assertEquals(listOf("a.pdf", "b.pdf"), onDisk)
        assertTrue(old.work === new.work && old.saver === new.saver && old.waiting === new.waiting)
    }

    /** One keeping of a draft at a time: two would each remove the content the other has just written. */
    @Test
    fun aDraftIsKeptByOneAtATime() {
        val held = java.util.concurrent.CountDownLatch(1)
        val goOn = java.util.concurrent.CountDownLatch(1)
        var calls = 0
        val drafts = Drafts(folder.newFolder(), free = {
            if (calls++ == 0) {
                held.countDown()
                goOn.await()
            }
            Long.MAX_VALUE
        })
        val content = aCopy("the pages")
        val first = kotlin.concurrent.thread { drafts.keep("a", "1", content) }
        held.await()

        val second = kotlin.concurrent.thread { drafts.keep("a", "2", content) }
        second.join(300)
        val waited = second.isAlive
        goOn.countDown()
        first.join()
        second.join()

        assertTrue("the second did not wait for the first", waited)
        assertEquals("the pages", drafts.all().single().data.readText())
        assertEquals("2", drafts.all().single().meta)
    }

    /** A job of an ended page finishes late: what it "gave" is still to be offered to the new page. */
    @Test
    fun whatWasGivenToAnEndedPageIsOfferedToTheNewOne() {
        val waiting = Waiting(File(folder.root, "waiting.json"))
        val earlier = waiting.newPage()
        val document = JSONObject().put("copy", "r_1").put("name", "a.pdf")
        waiting.add(listOf(document))
        waiting.newPage()

        waiting.gave(listOf(document), earlier)

        assertEquals(listOf("r_1"), waiting.take().first.map { it.getString("copy") })
    }


    /** Opening the very document that is being saved waits for it, and nothing else waits with it. */
    @Test
    fun openingADocumentBeingSavedWaitsOffTheQueue() {
        val stores = Stores.of(folder.newFolder("own"), folder.newFolder("cache"))
        val goOn = java.util.concurrent.CountDownLatch(1)
        val writing = java.util.concurrent.CountDownLatch(1)
        var stored = "old".toByteArray()
        val slow = object : Target {
            override fun openRead() = stored.inputStream()
            override fun openWrite() = object : java.io.ByteArrayOutputStream() {
                override fun close() {
                    writing.countDown()
                    goOn.await()
                    stored = toByteArray()
                }
            }
        }
        val content = aCopy("new content")
        val saving = kotlin.concurrent.thread { stores.saves.replace("r", "{}", slow, content) }
        writing.await()
        val order = java.util.concurrent.LinkedBlockingQueue<String>()

        stores.afterSaves(listOf("r")) { order.add("opened ${String(stored)}") }
        stores.afterSaves(listOf("other")) { order.add("another") }

        assertEquals("another", order.poll(2, java.util.concurrent.TimeUnit.SECONDS))
        goOn.countDown()
        saving.join()
        assertEquals("opened new content", order.poll(2, java.util.concurrent.TimeUnit.SECONDS))
    }

}
